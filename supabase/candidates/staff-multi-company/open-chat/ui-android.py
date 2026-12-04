"""Exercise only the dedicated disposable Android emulator through UI Automator."""
import json
import re
import sys
import time

import subprocess
from xml.etree import ElementTree as ET

avd = "emulator-5588"
pkg = "com.resicheck.connect.qa.app271local"

def adb(*args):
    return subprocess.check_output(["adb", "-s", avd, *args], timeout=18)

def nodes():
    dump = adb("exec-out", "uiautomator", "dump", "/dev/tty")
    if b"</hierarchy>" not in dump:
        return []
    xml = dump[dump.index(b"<?xml"):dump.index(b"</hierarchy>")+len(b"</hierarchy>")]
    return [n for n in ET.fromstring(xml).iter("node") if n.get("package")==pkg]

def find(label, clickable=False):
    deadline=time.monotonic()+30
    while time.monotonic()<deadline:
        for n in nodes():
            if (n.get("enabled")=="true" and (not clickable or n.get("clickable")=="true")
                    and label in (n.get("text"), n.get("content-desc"))):
                return n
    raise AssertionError("Missing Android control: "+label)

def tap(label):
    n=find(label, True)
    x,y,x2,y2=map(int,re.findall(r"\d+",n.get("bounds")))
    adb("shell","input","tap",str((x+x2)//2),str((y+y2)//2))

assert avd == "emulator-5588" and adb("emu","avd","name").splitlines()[0] == b"Connect_Demo_API36"

def labels(rows):
    return {value for n in rows for value in (n.get("text"), n.get("content-desc")) if value}

def states():
    pid = adb("shell","pidof",pkg).decode().strip()
    log = adb("logcat","--pid="+pid,"-d","-s","ReactNativeJS:I").decode(errors="replace")
    return [json.loads(s) for s in re.findall(r"STAFF_REVOKE_STATE (\{[^\r\n]*?\})",log)]

def open_north():
    tap("Funcionário · Oficina Norte")
    tap("Atendimentos")
    tap("Selecionar atendimento de Synthetic person 03")
    find("Mensagem")
    rows=nodes()
    assert {"Synthetic message 1","Funcionário · Oficina Norte"}.issubset(labels(rows))
    field=next(n for n in rows if n.get("class")=="android.widget.EditText")
    x,y,x2,y2=map(int,re.findall(r"\d+",field.get("bounds")))
    adb("shell","input","tap",str((x+x2)//2),str((y+y2)//2))
    adb("shell","input","text","Norte41")
    assert "Norte41" in labels(nodes())
    assert any(s["cached"] and s["draft"] and s["history"] for s in states())
    print("NORTE_ABERTA_COM_HISTORICO_CACHE_E_RASCUNHO", flush=True)

def closed():
    until=time.monotonic()+28
    while time.monotonic()<until:
        history=states()
        if history and history[-1]==dict(cached=False,draft=False,history=0,context=False,host=False,heading=False,inbox=0,loneSouth=True):
            break
        time.sleep(.25)
    else:
        raise AssertionError(history[-3:])
    rows=nodes()
    assert not ({"Mensagem","Norte41","Synthetic message 1","Synthetic person 03","Funcionário · Oficina Norte","Synthetic message 4"} & labels(rows))
    print("NORTE_FECHADA "+str(sorted(labels(rows))), flush=True)

def open_south():
    tap("Empresas")
    tap("Abrir empresa Oficina Sul")
    tap("Conversas")
    tap("Selecionar atendimento de Synthetic person 04")
    find("Mensagem")
    rows=nodes()
    assert {"Synthetic message 4","Funcionário · Oficina Sul"}.issubset(labels(rows))
    field=next(n for n in rows if n.get("class")=="android.widget.EditText")
    assert field.get("text") in ("","Mensagem")
    assert not ({"Synthetic message 1","Norte41","Synthetic person 03"} & labels(rows))
    print("SUL_ABERTA_POR_ESCOLHA_COM_COMPOSITOR_VAZIO",flush=True)

def dual():
    tap("Cliente · Oficina Norte")
    find("Empresas")
    assert "Meu chat" not in labels(nodes())
    tap("Empresas")
    tap("Abrir empresa Oficina Norte")
    rows=nodes()
    assert "Meu chat" not in labels(rows)
    assert "Definir como empresa padrão" not in labels(rows)
    tap("Conversas")
    find("Selecionar atendimento de Synthetic person 03")
    assert "Selecionar atendimento de Synthetic person 02" not in labels(nodes())
    tap("Selecionar atendimento de Synthetic person 03")
    find("Mensagem")
    assert "Synthetic message 1" in labels(nodes())
    print("DUPLO_PAPEL_SEM_MEU_CHAT_OUTRO_CLIENTE_ABERTO",flush=True)

if __name__ == "__main__":
    {"dual":dual,"north":open_north,"closed":closed,"south":open_south}[sys.argv[1]]()
