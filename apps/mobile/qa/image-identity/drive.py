"""Drives the test app on an emulator: photos in Downloads, system picker, Home and back."""
import json, re, subprocess, sys, time, pathlib
import xml.etree.ElementTree as ET
APP = 'com.resicheck.connect.demo'
photos, out = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
out.mkdir(parents=True, exist_ok=True)

def adb(*args, **kw):
    return subprocess.run(['adb', *args], capture_output=True, text=True, timeout=60, **kw).stdout
def shot(name):
    (out / f'{name}.png').write_bytes(subprocess.run(['adb', 'exec-out', 'screencap', '-p'], capture_output=True, timeout=60).stdout)
def nodes():
    adb('shell', 'uiautomator', 'dump', '/sdcard/ui.xml')
    try: return list(ET.fromstring(adb('shell', 'cat', '/sdcard/ui.xml')).iter('node'))
    except ET.ParseError: return []
def tap(node):
    x1, y1, x2, y2 = map(int, re.findall(r'\d+', node.get('bounds')))
    adb('shell', 'input', 'tap', str((x1 + x2) // 2), str((y1 + y2) // 2))
def screen_colour(label):
    """What the screen itself shows in the middle of a labelled view."""
    node = next((n for n in nodes() if n.get('content-desc') == label), None)
    if node is None: return None
    raw = subprocess.run(['adb', 'exec-out', 'screencap'], capture_output=True, timeout=60).stdout
    width, height = int.from_bytes(raw[:4], 'little'), int.from_bytes(raw[4:8], 'little')
    data = raw[len(raw) - width * height * 4:]
    x1, y1, x2, y2 = map(int, re.findall(r'\d+', node.get('bounds')))
    points = [((y1 * (8 - j) + y2 * j) // 8 * width + (x1 * (8 - i) + x2 * i) // 8) * 4 for i in range(3, 6) for j in range(3, 6)]
    return [sum(data[p + c] for p in points) // len(points) for c in range(3)]
def choose(name):
    for attempt in range(25):
        found = nodes()
        if not any('documentsui' in n.get('package', '') for n in found): time.sleep(1); continue
        def named(text): return next((n for n in found if any(t == text or t.startswith(text + ',') for t in (n.get('text') or '', n.get('content-desc') or ''))), None)
        if named(name): shot(f'picker-{name}'); tap(named(name)); return True
        title = [n for n in found if n.get('text') == 'Downloads']
        # Recent first: go to Downloads through the drawer, then scroll.
        if named('Show roots') and not title: tap(named('Show roots'))
        elif title and attempt < 4: tap(title[-1])
        else: adb('shell', 'input', 'swipe', '500', *(('1500', '500', '700') if attempt % 8 < 5 else ('700', '500', '1700')), '400')
        time.sleep(1.5)
    shot(f'picker-failed-{name}'); print('picker shows:', [t for n in found for t in (n.get('text'), n.get('content-desc')) if t]); return False

adb('shell', 'mkdir', '-p', '/sdcard/Download')
for n in range(6):
    for index in ((n * 11 + 3) % 64, (n * 11 + 4) % 64):
        name = f'foto-{index:02d}.png'
        adb('push', str(photos / name), f'/sdcard/Download/{name}')
        adb('shell', 'am', 'broadcast', '-a', 'android.intent.action.MEDIA_SCANNER_SCAN_FILE', '-d', f'file:///sdcard/Download/{name}')
adb('logcat', '-c'); adb('logcat', '-G', '16M')
log = subprocess.Popen(['adb', 'logcat', '-v', 'time', 'ReactNativeJS:V', 'AndroidRuntime:E', '*:S'], stdout=subprocess.PIPE, text=True, errors='replace')
adb('shell', 'am', 'start', '-n', f'{APP}/.MainActivity')
import threading, queue
lines = queue.Queue()
threading.Thread(target=lambda: [lines.put(l) for l in log.stdout], daemon=True).start()
results, homes, end = {}, [], time.time() + 1500
last = time.time()
while time.time() < end:
    if homes and time.time() > homes[0]:
        homes.pop(0); shot(f'browse-{len(homes)}'); adb('shell', 'input', 'keyevent', 'HOME'); time.sleep(2); adb('shell', 'am', 'start', '-n', f'{APP}/.MainActivity'); print('home and back', flush=True)
    try: line = lines.get(timeout=1)
    except queue.Empty:
        if time.time() - last > 420: print('no output for 7 minutes'); break
        continue
    last = time.time(); print(line.rstrip()[:4000], flush=True)
    m = re.search(r'IMAGE_QA (\w+) ([\[{].*[\]}])', line)
    if not m:
        if 'FATAL EXCEPTION' in line or 'runtime not ready' in line: end = min(end, time.time() + 5)
        continue
    event, value = m.group(1), json.loads(m.group(2)); results.setdefault(event, []).append(value)
    if event == 'SELFTEST': homes = [time.time() + s for s in (15, 40, 65)]
    if event == 'BROWSE': homes = []
    if event == 'SLOW_COMPOSER': shot('slow'); print('composer on screen:', screen_colour('Imagem local, não enviada'), flush=True)
    if event == 'PART_FAILED': print('focus:', [l.strip() for l in adb('shell', 'dumpsys', 'window').splitlines() if 'mCurrentFocus' in l]); shot('failed-' + value['name']); print('composer on screen:', screen_colour('Imagem local, não enviada')); print('on screen:', [t for n in nodes() for t in (n.get('text'), n.get('content-desc')) if t], flush=True)
    if event == 'PICK' and not choose(value['name']): print('picker: file not found', value['name']); adb('shell', 'input', 'keyevent', 'BACK')
    if event in ('DONE', 'FAILED'): break
shot('end'); log.terminate()
one = lambda name: (results.get(name) or [{}])[0]
browse, send, picked = one('BROWSE'), one('SEND'), one('PICKED')
checks = {
    'finished': 'DONE' in results, 'checker detects a planted fault': one('SELFTEST').get('detected') is True,
    'enough drawn thumbnails': browse.get('images', 0) > 3000 and browse.get('rows', 0) >= 15,
    'no wrong thumbnail while browsing': browse.get('wrong') == [],
    'opened photos match': browse.get('opened', 0) >= 5 and browse.get('wrongOpened') == 0,
    'sent photos match': send.get('attempts', 0) > 0 and send.get('good') == send.get('attempts') and send.get('wrong') == [],
    'sent photos come into view and load': 'LATE_BUBBLE' not in results,
    'readers of old messages stay there': 'STAYED' in results and 'PULLED' not in results,
    'picked photos match': picked.get('attempts', 0) > 0 and picked.get('good') == picked.get('attempts') and picked.get('wrong') == [],
}
print('RESULT ' + json.dumps(checks, indent=1)); sys.exit(0 if all(checks.values()) else 1)
