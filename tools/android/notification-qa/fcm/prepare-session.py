"""Wire the already prepared loopback Firebase QA app to one native session owner."""
import argparse
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument("android", type=Path, help="Isolated QA Gradle root with the prior FCM fixture installed")
args = parser.parse_args()
kit = Path(__file__).resolve().parent
native = kit.parents[3] / "apps/mobile/native/privacy"
app = args.android / "app"
qa_package = "com.resicheck.connect.qa.app271local"
root = app / "src/main/java"
bridge = root / qa_package.replace(".", "/")
notifications = root / "com/resicheck/connect/notifications"
gradle = (app / "build.gradle").read_text(encoding="utf-8")
package_file = bridge / "ConnectPrivacyPackage.kt"
package = package_file.read_text(encoding="utf-8")
entry = "com.resicheck.connect.notifications.QaPushModule"
original = "listOf(" + entry + "(context), ConnectPrivacyModule(context), ConnectSecureSessionModule(context),"
paired = entry + ".modules(context) + listOf(ConnectPrivacyModule(context),"
if ("namespace '" + qa_package + "'") not in gradle or "applicationId 'com.resicheck.connect.pendingonlineqa'" not in gradle:
    raise SystemExit("Isolated QA Android project required")
if package.count(original) + package.count(paired) != 1:
    raise SystemExit("Existing FCM QA composition required")
store = bridge / "ConnectSecureSessionStore.kt"
if 'const val PROJECT_REF = "connectappqaloopback"' not in store.read_text(encoding="utf-8"):
    raise SystemExit("Loopback session store required")

for filename in ["ConnectSecureSessionStore.kt", "ConnectSecureSessionModule.kt"]:
    source = (native / filename).read_text(encoding="utf-8").replace("com.resicheck.connect.demo", qa_package)
    if filename == store.name:
        source = source.replace('PROJECT_REF = "ibdlvlwdzmsrbqadrudb"', 'PROJECT_REF = "connectappqaloopback"')
    (bridge / filename).write_text(source, encoding="utf-8")
for filename in ["QaSessionOwner.kt", "QaPushDelivery.kt", "QaPushModule.kt", "QaConnectMessagingService.kt"]:
    source = (kit / filename).read_text(encoding="utf-8").replace("com.resicheck.connect.demo", qa_package)
    (notifications / filename).write_text(source, encoding="utf-8")
package_file.write_text(package.replace(original, paired), encoding="utf-8")
