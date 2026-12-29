"""Connect-only release checks. No network for review or local package validation."""
from app_links import declaration, verify_local
import hashlib
import io
import json
import os
from pathlib import Path
import re
import sys
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parent
REPO = "Spinon/Resicheck_Connect"
DOMAIN = "connect.resicheck.com.br"
DIRECTORY = "public_html/connect/"
CONFIG = "connect-public-config.json"
INDEX = "index.html"
ASSETS = (r"_expo/static/css/connect-web-[a-f0-9]{32}\.css",
          r"_expo/static/js/web/index-[a-f0-9]{32}\.js")


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def review(version, commit, plan=None):
    if plan is None:
        plan = json.loads((ROOT / "release.json").read_bytes())
    require(re.fullmatch(r"\d+\.\d+\.\d+", version) and version == plan["version"], "versão")
    require(type(plan["build"]) is int and (plan["build"] == {"0.1.0": 50, "0.1.1": 51, "0.1.2": 52, "0.1.3": 53, "0.1.4": 54, "0.1.5": 55, "0.1.6": 56}[version] if version in ("0.1.0", "0.1.1", "0.1.2", "0.1.3", "0.1.4", "0.1.5", "0.1.6") else plan["build"] == int(version.split(".")[-1]) > 0), "build")
    require(re.fullmatch("[a-f0-9]{40}", commit) and commit == plan["commit"], "commit")
    require((plan["domain"], plan["directory"]) == (DOMAIN, DIRECTORY), "destino")
    files = plan["files"]
    fixed = {INDEX, CONFIG, "metadata.json", "third-party/unicode-data-V3.txt",
             "third-party/unicode-segmenter-MIT.txt"}
    require(fixed <= files.keys() and len(files) == 8, "inventário")
    for pattern in (*ASSETS, r"assets/assets/resicheck-icon-round\.[a-f0-9]{32}\.png"):
        require(sum(bool(re.fullmatch(pattern, p)) for p in files) == 1, "caminho")
    digests = [plan[k] for k in ("web_sha256", "apk_sha256", "notes_sha256", "previous_index")]
    digests += list(files.values())
    require(all(re.fullmatch("[0-9a-f]{64}", h) for h in digests), "SHA-256")
    require(len(set(digests)) == len(digests), "hash repetido")
    if "invite_fallback_sha256" in plan:
        require(plan["invite_fallback_sha256"] == sha((ROOT / "invite-routes.htaccess").read_bytes()),
                "regra Web dos convites")
    declaration(plan)
    if version in ("0.1.0", "0.1.1", "0.1.2", "0.1.3", "0.1.4", "0.1.5", "0.1.6"):
        require(plan.get("app_links", {}).get("previous") == "identical" and
                "invite_fallback_sha256" in plan, "associação e rotas da versão")
    return plan


def assets(plan):
    return [p for p in plan["files"] if any(re.fullmatch(s, p) for s in ASSETS)]


def archive(plan, data):
    require(sha(data) == plan["web_sha256"], "ZIP divergente")
    with ZipFile(io.BytesIO(data)) as z:
        names = set(plan["files"])
        dirs = {"/".join(p.split("/")[:i]) + "/" for p in names for i in range(1, p.count("/") + 1)}
        require(set(z.namelist()) == names | dirs and len(z.namelist()) == len(names | dirs), "conteúdo")
        for f in z.infolist():
            require(f.external_attr >> 16 == (0o40755 if f.is_dir() else 0o100644), "modo")
        files = {p: z.read(p) for p in names}
    for p, value in files.items():
        require(sha(value) == plan["files"][p], "arquivo divergente")
    for p in assets(plan):
        require(('"/' + p + '"').encode() in files[INDEX], "referência")
    require(plan["version"].encode() in files[next(p for p in files if p.endswith(".js"))], "bundle")
    return files


def local(plan, folder):
    prefix = f"Connect-{plan['version']}-build{plan['build']}-{plan['commit'][:12]}"
    archive(plan, (folder / (prefix + "-web.zip")).read_bytes())
    for filename, key in [(prefix + "-Phone.apk", "apk_sha256"),
                          ("NOTAS-" + plan["version"] + ".md", "notes_sha256")]:
        require(sha((folder / filename).read_bytes()) == plan[key], key)
    verify_local(plan, folder / (prefix + "-Phone.apk"))


if __name__ == "__main__":
    try:
        p = review(os.environ["VERSION"], os.environ["SOURCE_SHA"])
        if len(sys.argv) == 2:
            local(p, Path(sys.argv[1]))
            print("ZIP, 8 arquivos, APK e notas conferidos.")
        else:
            require(len(sys.argv) == 1 and os.environ.get("GITHUB_REPOSITORY") == REPO
                    and os.environ.get("GITHUB_REF") == "refs/heads/main"
                    and os.environ.get("GITHUB_EVENT_NAME") == "workflow_dispatch", "origem")
        print("Manifesto Connect validado:", p["version"], p["commit"], DIRECTORY)
    except Exception:
        sys.exit("Validação recusada. Confira a revisão, versão e integridade do lote.")
