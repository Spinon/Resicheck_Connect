"""Run against a fresh, isolated emulator and the local testOnly APK. No Firebase."""
import argparse
import base64
import json
import re
import subprocess
import threading
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

parser = argparse.ArgumentParser()
parser.add_argument("--serial", required=True)
args = parser.parse_args()
pkg = "com.resicheck.connect.pendingonlineqa.coldprobe"
user = "10000000-0000-4000-8000-000000000002"
event = ""
mode = "valid"
calls = []

def access(exp):
    payload = base64.urlsafe_b64encode(json.dumps(dict(sub=user, exp=exp)).encode()).decode().rstrip("=")
    return "fixture." + payload + ".fixture"

class Gateway(BaseHTTPRequestHandler):
    def log_message(self, *args): pass
    def do_POST(self):
        data = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        status, reply = 403, False
        if self.path == "/auth/token?grant_type=refresh_token":
            calls.append("refresh")
            if data.get("refresh_token") in ("synthetic-cold-fixture", "synthetic-rotated") and mode != "revoked-auth":
                expires = int(time.time()) + (600 if mode != "expired" else -60)
                status, reply = 200, dict(user=dict(id=user,role="authenticated"), token_type="bearer",
                    refresh_token="synthetic-rotated", access_token=access(expires))
        elif self.path == "/rpc/can_display_connect_android_push":
            calls.append("decision")
            if data == {"p_event":event} and self.headers.get("Authorization","").startswith("Bearer fixture."):
                status, reply = 200, mode == "valid"
        encoded = json.dumps(reply).encode()
        self.send_response(status)
        self.send_header("Content-Length", str(len(encoded)))
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(encoded)

def adb(*argv, check=True):
    result = subprocess.run(["adb","-s",args.serial,*argv], capture_output=True, text=True, timeout=25)
    if check and result.returncode: raise RuntimeError("ADB operation failed: " + argv[0])
    return result.stdout.strip()

def stopped():
    info = adb("shell","dumpsys","package",pkg)
    line = next(line for line in info.splitlines() if re.match(r"\s*User 0:",line))
    return " stopped=true" in line

def pid():
    return adb("shell","pidof",pkg,check=False)

def kill_cached():
    before = pid()
    assert before and not stopped(), "A running process outside force-stop is required"
    for _ in range(14):
        adb("shell","am","kill","--user","0",pkg)
        time.sleep(.4)
        if not pid(): break
    assert not pid() and not stopped(), "Process death not observed"
    return before

def probe(step, *extra):
    out = adb("shell","am","broadcast","-n",pkg+"/com.resicheck.connect.notifications.Probe",
        "--es","step",step,*extra)
    assert "result=41" in out, step + " did not complete"

def deliver(expected_calls, visible):
    global event
    event = str(uuid.uuid4())
    start = len(calls)
    probe("deliver","--es","event",event)
    assert calls[start:] == expected_calls, (mode, calls[start:])
    rows = [l for l in adb("shell","dumpsys","notification").splitlines()
            if "NotificationRecord(" in l and pkg in l and event in l and "pkg=" in l]
    assert len(rows) == int(visible), (mode, len(rows))

assert args.serial.startswith("emulator-")
assert "Connect_FCM_Disposable_041" in adb("emu","avd","name")
assert "TEST_ONLY" in adb("shell","dumpsys","package",pkg)
assert "tcp:56481" not in adb("reverse","--list")
server = ThreadingHTTPServer(("127.0.0.1",0),Gateway)
threading.Thread(target=server.serve_forever,daemon=True).start()
try:
    adb("reverse","tcp:56481","tcp:"+str(server.server_port))
    adb("shell","pm","grant",pkg,"android.permission.POST_NOTIFICATIONS")
    adb("shell","input","keyevent","KEYCODE_WAKEUP")
    adb("shell","wm","dismiss-keyguard")
    adb("shell","am","start","-W","-n",pkg+"/com.resicheck.connect.qa.app271local.PrivacyActivity")
    adb("shell","am","start","-W","-a","android.intent.action.MAIN","-c","android.intent.category.HOME")
    probe("seed")
    adb("shell","input","keyevent","KEYCODE_SLEEP")
    old_pid = kill_cached()
    deliver(["refresh","decision"], True)
    new_pid = pid()
    assert new_pid and new_pid != old_pid and not stopped()
    assert "mWakefulness=Asleep" in adb("shell","dumpsys","power")
    print("PASS cold: previous PID",old_pid,"new PID",new_pid,"stopped=false; asleep; 1 refresh, 1 decision, 1 OS notice")
    mode = "revoked-rpc"
    deliver(["decision"],False)
    mode = "expired"
    kill_cached()
    deliver(["refresh"],False)
    mode = "revoked-auth"
    deliver(["refresh"],False)
    mode = "valid"
    probe("logout-during-rotation","--es","synthetic_access",access(int(time.time())+600))
    kill_cached()
    deliver([],False)
    print("PASS revoked decision, expired bearer, refused refresh, concurrent logout, empty vault: zero new notices")
    adb("shell","am","force-stop",pkg)
    assert not pid() and stopped()
    print("CONTROL force-stop: stopped=true, no forced test stimulus")
finally:
    adb("reverse","--remove","tcp:56481",check=False)
    server.shutdown()
    server.server_close()
