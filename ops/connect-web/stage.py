"""Prepare the exact web ZIP in connect-web through the signed-in GitHub CLI."""
import base64
import os
from pathlib import Path
import subprocess
import sys
from release import REPO, local, require, review
from publish import get_zip


def main():
    plan = review(os.environ["VERSION"], os.environ["SOURCE_SHA"])
    folder = Path(sys.argv[1])
    local(plan, folder)
    prefix = f"Connect-{plan['version']}-build{plan['build']}-{plan['commit'][:12]}"
    data = base64.b64encode((folder / (prefix + "-web.zip")).read_bytes()).decode("ascii")
    size = (len(data) + 11) // 12
    require(size <= 46000, "arquivo acima do limite operacional")
    parts = {"CONNECT_WEB_PART_%02d" % i: data[i*size:(i+1)*size] for i in range(12)}
    get_zip(plan, parts)
    if sys.argv[2:] == ["--prepare"]:
        for name, chunk in parts.items():
            subprocess.run(["gh", "secret", "set", name, "--env", "connect-web", "--repo", REPO],
                           input=chunk.encode("ascii"), check=True, stdout=subprocess.DEVNULL)
        print("Pacote preparado no ambiente connect-web. Executar conferir.")
    else:
        print("Ensaio de transporte e hashes concluído.")


if __name__ == "__main__":
    main()
