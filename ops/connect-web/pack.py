"""Build the exact web ZIP of a lot and pin release.json. Local files only, no network.

Usage: python -B pack.py EXPORT APK NOTES OUTPUT (VERSION, BUILD and SOURCE_SHA in the environment).
EXPORT is the Expo web export with connect-public-config.json and third-party/ copied in.
"""
import json
import os
from pathlib import Path
import shutil
import sys
import time
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

from release import CONFIG, INDEX, ROOT, local, require, review, sha


def pack(files):
    dirs = {"/".join(p.split("/")[:i]) + "/" for p in files for i in range(1, p.count("/") + 1)}
    return sorted(dirs) + sorted(files)


def main():
    export, apk, notes, output = map(Path, sys.argv[1:])
    version, build, commit = os.environ["VERSION"], int(os.environ["BUILD"]), os.environ["SOURCE_SHA"]
    before = json.loads((ROOT / "release.json").read_bytes())
    require(before["version"] != version, "manifesto já trocado; restaurar o anterior antes de repetir")
    files = {p.relative_to(export).as_posix(): p.read_bytes() for p in export.rglob("*") if p.is_file()}
    require(sha(files[CONFIG]) == before["files"][CONFIG], "configuração pública diferente da publicada")
    output.mkdir(parents=True, exist_ok=False)
    prefix = f"Connect-{version}-build{build}-{commit[:12]}"
    target = output / (prefix + "-web.zip")
    with ZipFile(target, "w", ZIP_DEFLATED, compresslevel=9) as z:
        for name in pack(files):
            item = ZipInfo(name, time.gmtime()[:6])
            item.create_system = 3
            item.external_attr = (0o40755 if name.endswith("/") else 0o100644) << 16
            if name.endswith("/"):
                z.writestr(item, b"")
            else:
                z.writestr(item, files[name], ZIP_DEFLATED, 9)
    require(target.stat().st_size <= 414000, "arquivo acima do limite operacional")
    shutil.copyfile(apk, output / (prefix + "-Phone.apk"))
    shutil.copyfile(notes, output / f"NOTAS-{version}.md")
    plan = {**before, "version": version, "build": build, "commit": commit,
            "web_sha256": sha(target.read_bytes()), "apk_sha256": sha(apk.read_bytes()),
            "notes_sha256": sha(notes.read_bytes()), "previous_index": before["files"][INDEX],
            "files": {p: sha(files[p]) for p in sorted(files)}}
    local(review(version, commit, plan), output)
    (ROOT / "release.json").write_bytes((json.dumps(plan, indent=2) + "\n").encode())
    print(json.dumps({"zip": target.name, "bytes": target.stat().st_size, "apk_sha256": plan["apk_sha256"]}))


if __name__ == "__main__":
    main()
