"""Index last, never write configuration. Intentionally unprovisioned."""
import ftplib
import io
import json
import os
import re
import secrets
import ssl
import subprocess
import sys
from urllib.request import build_opener, HTTPRedirectHandler
from release import CONFIG, DOMAIN, INDEX, REPO, archive, assets, require, review, sha

# Only set by a reviewed change following provider-side verification of the jail.
APPROVED_FTPS_HOST = None


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def public(path):
    url = "https://" + DOMAIN + "/" + ("" if path == INDEX else path)
    with build_opener(NoRedirect).open(url + "?check=" + secrets.token_hex(10), timeout=15) as response:
        require(response.status == 200, "HTTPS")
        return response.read(8_000_000)


def get_zip(plan):
    draft = os.environ["CONNECT_DRAFT_ID"]
    require(re.fullmatch("[1-9][0-9]{0,18}", draft), "rascunho")

    def api(path, accept):
        return subprocess.check_output(
            ["gh", "api", f"repos/{REPO}/releases/{path}", "-H", "Accept: " + accept],
            stderr=subprocess.DEVNULL, timeout=40,
            env={k: os.environ[k] for k in ("PATH", "HOME", "GH_TOKEN")})

    release = json.loads(api(draft, "application/vnd.github+json"))
    require(release["draft"] is True and release["target_commitish"] == plan["commit"], "origem")
    expected = f"Connect-{plan['version']}-build{plan['build']}-{plan['commit'][:12]}-web.zip"
    item, = [x for x in release["assets"] if x["name"] == expected]
    require(item["size"] < 8_000_000 and item["digest"] == "sha256:" + plan["web_sha256"], "artefato")
    return archive(plan, api("assets/" + str(int(item["id"])), "application/octet-stream"))


class Site:
    def __init__(self, ftp):
        self.ftp = ftp

    def read(self, name):
        data = io.BytesIO()
        self.ftp.retrbinary("RETR " + name, data.write)
        return data.getvalue()

    def create(self, name, data):
        folder, _, base = name.rpartition("/")
        entries = dict(self.ftp.mlsd(folder))
        if base in entries:
            require(entries[base]["type"] == "file" and self.read(name) == data, "colisão")
            return
        self.ftp.storbinary("STOR " + name, io.BytesIO(data))
        require(self.read(name) == data, "transferência")

    def replace(self, old, new):
        temp = "connect-index-" + secrets.token_hex(16) + ".html"
        self.create(temp, new)
        require(self.read(INDEX) == old, "alteração concorrente")
        self.ftp.rename(temp, INDEX)
        require(self.read(INDEX) == new, "troca")


def promote(plan, files, site, read_public, mode):
    require(mode in ("publicar", "reverter"), "modo")
    old = site.read("connect-previous-" + plan["previous_index"] + ".html") if mode == "reverter" else site.read(INDEX)
    require(sha(old) == plan["previous_index"], "versão anterior")
    before, after = (old, files[INDEX]) if mode == "publicar" else (files[INDEX], old)
    require(site.read(CONFIG) == files[CONFIG] == read_public(CONFIG), "configuração")
    require(site.read(INDEX) == before == read_public(INDEX), "índice atual")
    if mode == "publicar":
        site.create("connect-previous-" + plan["previous_index"] + ".html", old)
        for path in assets(plan):
            site.create(path, files[path])
            require(read_public(path) == files[path], "ativo público")
    require(site.read(CONFIG) == files[CONFIG], "configuração alterada")
    try:
        site.replace(before, after)
        require(read_public(INDEX) == after and read_public(CONFIG) == files[CONFIG], "verificação final")
    except Exception:
        # An interrupted rename may already have succeeded. Never overwrite a third version.
        if mode == "publicar" and site.read(INDEX) == after:
            site.replace(after, old)
            require(read_public(INDEX) == old, "reversão pendente")
            print("Índice anterior restaurado e conferido.")
        raise


def main():
    require(APPROVED_FTPS_HOST and os.environ["GITHUB_REPOSITORY"] == REPO
            and os.environ["GITHUB_REF"] == "refs/heads/main"
            and os.environ["GITHUB_EVENT_NAME"] == "workflow_dispatch", "sem habilitação")
    plan = review(os.environ["VERSION"], os.environ["SOURCE_SHA"])
    require(os.environ["PAIRED_APK_SHA"] == plan["apk_sha256"], "par Android")
    files = get_zip(plan)
    user, password = (os.environ[k] for k in ("CONNECT_FTPS_USER", "CONNECT_FTPS_PASSWORD"))
    require(user and password and not (set(user + password) & set("\r\n")), "identidade")
    with ftplib.FTP_TLS(context=ssl.create_default_context(), timeout=20) as ftp:
        ftp.connect(APPROVED_FTPS_HOST, 21)
        ftp.login(user, password)
        ftp.prot_p()
        require(ftp.pwd() == "/", "diretório virtual")
        promote(plan, files, Site(ftp), public, os.environ["MODE"])
    print("Índice e configuração conferidos. Conferir banner e distribuição do par.")


if __name__ == "__main__":
    try:
        main()
    except Exception:
        sys.exit("Operação interrompida. Confira o índice servido antes de continuar. Não distribuir o APK.")
