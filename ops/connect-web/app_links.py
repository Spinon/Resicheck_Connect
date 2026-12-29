"""Connect only. Only the reviewed successor may claim the domain."""
import hashlib
import json
import re
import subprocess
import os
from pathlib import Path

PACKAGE = "com.resicheck.connect.pendingonlinephone"
DOMAIN = "connect.resicheck.com.br"
PATH = ".well-known/assetlinks.json"
DEBUG = "fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c"
APPROVED = frozenset({"a1f3d659d3e2731acd06b7f2daf47b09e44b47c46b810ce2531d3e99c2056102"})
ID = "........-....-....-....-............"
ROUTES = [f"/v1/membership-invites/{kind}/{ID}/{ID}" for kind in ("staff","patient")]


def require(ok):
    if not ok:
        raise ValueError("Associação Connect não comprovada")


def declaration(plan):
    if "app_links" not in plan:
        return None
    item = plan["app_links"]
    require(plan["domain"] == DOMAIN and plan["directory"] == "public_html/connect/")
    require(set(item) == {"certificate_sha256", "previous", "sha256"})
    pin = item["certificate_sha256"]
    require(re.fullmatch("[0-9a-f]{64}", pin) and pin != DEBUG and pin in APPROVED)
    require(item["previous"] in ("absent", "identical"))
    data = render(pin)
    require(hashlib.sha256(data).hexdigest() == item["sha256"])
    return data


def render(pin):
    require(re.fullmatch("[0-9a-f]{64}", pin) and pin != DEBUG and pin in APPROVED)
    fingerprint = bytes.fromhex(pin).hex(":").upper()
    return (json.dumps([{"relation":["delegate_permission/common.handle_all_urls"],
        "target":{"namespace":"android_app","package_name":PACKAGE,
                  "sha256_cert_fingerprints":[fingerprint]}}], indent=2)+"\n").replace("\n","\r\n").encode()


def rotation_signers(apk, tools):
    # apksigner prints different signers by SDK for v3.1. Verify every supported
    # platform against the actual lineage instead of selecting a line of text.
    checker = Path(__file__).with_name("ConnectRotation.java")
    jar = tools / "lib" / "apksigner.jar"
    result = subprocess.check_output(
        ["java", "--class-path", str(jar), str(checker), str(apk)],
        encoding="ascii", timeout=120).strip()
    require(re.fullmatch(r"[0-9a-f]{64} [0-9a-f]{64}", result))
    return result.split()


def approved_successor(previous, current):
    require(previous == DEBUG)
    render(current)
    return current


def check_manifest(info, xml):
    version = re.match(r"package: name='([^']+)' versionCode='(\d+)' ", info)
    require(version and version[1] == PACKAGE and int(version[2]) > 43
            and "application-debuggable" not in info and "sdkVersion:'24'" in info
            and "targetSdkVersion:'36'" in info and "android:sharedUserId(" not in xml)
    activities = re.split(r"(?m)^      E: ", xml)
    matches = [a for a in activities if "android.intent.category.BROWSABLE" in a]
    require(len(matches) == 1 and matches[0].startswith("activity "))
    segments = matches[0].split("E: intent-filter")
    attrs = segments[0]
    require(re.search(r'android:name\([^)]*\)="com\.resicheck\.connect\.demo\.PrivacyActivity"', attrs)
            and re.search(r"android:exported\([^)]*\)=\(type 0x12\)0xffffffff", attrs)
            and re.search(r"android:launchMode\([^)]*\)=\(type 0x10\)0x2\b", attrs))
    filters = [x for x in segments[1:] if "android.intent.category.BROWSABLE" in x]
    require(len(filters) == 1 and re.search(r"android:autoVerify[^\n]*0xffffffff", filters[0]))
    require(filters[0].count("E: action ") == 1 and filters[0].count("E: category ") == 2)
    names = re.findall(r'android:name\([^)]*\)="([^"]*)"', filters[0])
    require(sorted(names) == sorted(["android.intent.action.VIEW",
            "android.intent.category.DEFAULT", "android.intent.category.BROWSABLE"]))
    require(len(re.findall(r"android:(?:scheme|host|path\w*|port|mimeType)\(", filters[0])) == 6)
    rows = []
    for item in filters[0].split("E: data ")[1:]:
        fields = re.findall(r'android:(\w+)\([^)]*\)="([^"]*)"', item)
        require(len(fields) == 3)
        rows.append(dict(fields))
    require(len(rows) == 2 and all({"scheme":"https", "host":DOMAIN, "pathPattern":route}
                                   in rows for route in ROUTES))


def inspect(apk, tools, final=False):
    def aapt(*args):
        return subprocess.check_output([str(tools / ("aapt.exe" if os.name == "nt" else "aapt")),
                                        "dump", *args], encoding="utf8", errors="replace")
    check_manifest(aapt("badging", str(apk)), aapt("xmltree", str(apk), "AndroidManifest.xml"))
    if final:
        result = subprocess.check_output(
            ["java", "--class-path", str(tools / "lib" / "apksigner.jar"),
             str(Path(__file__).with_name("ConnectFinal.java")), str(apk)],
            encoding="ascii", timeout=120).strip()
        require(result in APPROVED)
        return result
    return approved_successor(*rotation_signers(apk, tools))


def verify_local(plan, apk):
    if declaration(plan) is not None:
        require(hashlib.sha256(apk.read_bytes()).hexdigest()==plan["apk_sha256"])
        require(inspect(apk, Path(os.environ["CONNECT_BUILD_TOOLS"]).resolve(strict=True),
                        final=(plan.get("version"), plan.get("build")) in (("0.1.0", 50), ("0.1.1", 51), ("0.1.2", 52), ("0.1.3", 53), ("0.1.4", 54), ("0.1.5", 55), ("0.1.6", 56)))
                ==plan["app_links"]["certificate_sha256"])


if __name__ == "__main__":
    import sys
    apk, folder = map(Path, sys.argv[1:])
    data = render(inspect(apk,Path(os.environ["CONNECT_BUILD_TOOLS"]).resolve(strict=True)))
    folder.mkdir(exist_ok=False)
    (folder/".well-known").mkdir()
    (folder/PATH).write_bytes(data)
    print(PATH,hashlib.sha256(data).hexdigest())
