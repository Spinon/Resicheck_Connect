"""Build a local-only notification test APK with the Android SDK and a disposable key."""
import argparse
import os
from pathlib import Path
import subprocess
import tempfile
import zipfile

parser = argparse.ArgumentParser()
parser.add_argument("--sdk", type=Path, required=True)
parser.add_argument("--jdk", type=Path, required=True)
parser.add_argument("--out", type=Path, required=True)
args = parser.parse_args()
here = Path(__file__).resolve().parent
root = here.parents[2]
win = os.name == "nt"
exe = ".exe" if win else ""
sdk = args.sdk / "build-tools" / "36.0.0"
platform = args.sdk / "platforms" / "android-36" / "android.jar"
java = args.jdk / "bin"
presenter = root / "apps/mobile/native/notifications/ConnectNotificationPresenter.java"

def run(*command):
    subprocess.run([str(arg) for arg in command], check=True)

with tempfile.TemporaryDirectory() as temp:
    stage = Path(temp)
    classes = stage / "classes"
    classes.mkdir()
    run(java / ("javac" + exe), "-encoding", "UTF-8", "--release", "8", "-classpath", platform,
        "-d", classes, presenter, here / "QaDelivery.java", here / "QaHome.java")
    run(java / ("java" + exe), "-cp", sdk / "lib/d8.jar", "com.android.tools.r8.D8", "--min-api", "26",
        "--lib", platform, "--output", stage, *classes.rglob("*.class"))
    base = stage / "base.apk"
    run(sdk / ("aapt2" + exe), "link", "--manifest", here / "AndroidManifest.xml", "-I", platform, "-o", base)
    with zipfile.ZipFile(base, "a") as apk:
        apk.write(stage / "classes.dex", "classes.dex")
    aligned = stage / "aligned.apk"
    run(sdk / ("zipalign" + exe), "-f", "4", base, aligned)
    key = stage / "qa.p12"
    run(java / ("keytool" + exe), "-genkeypair", "-alias", "localqa", "-keyalg", "RSA",
        "-keystore", key, "-storepass", "localtest", "-validity", "1", "-dname", "CN=Disposable Android QA")
    args.out.parent.mkdir(parents=True, exist_ok=True)
    signer = sdk / "lib/apksigner.jar"
    run(java / ("java" + exe), "-jar", signer, "sign", "--ks", key, "--ks-pass", "pass:localtest",
        "--out", args.out, aligned)
    run(java / ("java" + exe), "-jar", signer, "verify", args.out)
