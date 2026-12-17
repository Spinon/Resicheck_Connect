"""Index last. Never change public configuration or access the parent site."""
import ftplib
from app_links import declaration, PATH, ROUTES
from urllib.error import HTTPError
import io
import base64
import os
import re
import secrets
import ssl
import socket
import sys
from urllib.request import build_opener, HTTPRedirectHandler
from release import ROOT, CONFIG, DOMAIN, INDEX, REPO, archive, assets, require, review, sha

# hPanel: connect.resicheck.com.br > FTP accounts. Route to the assigned IP only.
FTP_ADDRESS = "ftp.resicheck.com.br"
FTP_IP = "46.202.145.6"
TLS_NAME = "srv1781.hstgr.io"
PROMOTION = True
STEP = "origem"


def stage(name):
    global STEP
    STEP = name
    print("Connect /", name, flush=True)


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def public(path):
    url = "https://" + DOMAIN + "/" + ("" if path == INDEX else path)
    # Probe the exact path a recipient loads, including the normal CDN cache key.
    invite = path.startswith("v1/membership-invites/")
    if not invite:
        url += "?check=" + secrets.token_hex(10)
    with build_opener(NoRedirect).open(url, timeout=15) as response:
        require(response.status == 200, "HTTPS")
        if invite:
            require(response.headers.get_content_type() == "text/html", "MIME convite")
            cache = response.headers.get("Cache-Control", "").lower().split(",")
            require("no-store" in {item.strip() for item in cache}, "cache convite")
        if path == PATH:
            require(response.headers.get_content_type()=="application/json", "MIME associação")
        return response.read(8_000_000)


def get_zip(plan, parts=os.environ):
    # Only explicit, environment-protected inputs. Never expand all secrets.
    data = "".join(parts.get("CONNECT_WEB_PART_%02d" % i, "") for i in range(12))
    return archive(plan, base64.b64decode(data, validate=True))


def verify_scope(ftp):
    require(ftp.pwd() == "/", "raiz")
    for folder, child in (("", "_expo"), ("_expo", "static"), ("_expo/static", "css"),
                          ("_expo/static", "js"), ("_expo/static/js", "web")):
        entries = dict(ftp.mlsd(folder))
        require(entries[child]["type"] == "dir", "pasta")
        require(all(v.get("type") in {"file", "dir", "cdir", "pdir"} for v in entries.values()),
                "tipo desconhecido")
        if not folder:
            require(all(entries[n]["type"] == "file" for n in [INDEX, CONFIG]), "arquivos")
            require(not {"public_html", "domains", "wp-admin", "wp-config.php"} & entries.keys(),
                    "escopo inesperado")


def verify_invite_routes(read_public, index):
    for route in ROUTES:
        probe = route.lstrip("/").replace(".", "0")
        require(read_public(probe) == index, "fallback Web do convite")


def links_before(plan, site, read_public, index, mode):
    data = declaration(plan)
    # A missing Web fallback must not strand a Web-only rollback.
    if data is not None or ("invite_fallback_sha256" in plan and mode != "reverter"):
        verify_invite_routes(read_public, index)
    if data is None:
        return
    expected = data if mode=="reverter" or plan["app_links"]["previous"]=="identical" else None
    require(site.link_state() == expected, "associação anterior")
    try:
        actual = read_public(PATH)
    except HTTPError as error:
        if error.code != 404:
            raise
        actual = None
    require(actual == expected, "HTTPS associação anterior")


# Same Connect-only FTPS channel. No path, file or content supplied by the operator.
RULE = ".htaccess"
PRIOR = "ab28d6116e8ced3b3f83f892ce7fdcc58c7cb684c489a168c777284374e890a5"
MERGED = "7eb55e8e341c3407dac21c6f410d4e680e7e9c5d37f58ae28dc507285a49e771"


def swap_rule(site, before, after):
    tmp = ".connect-routes-" + secrets.token_hex(16)
    require(tmp not in dict(site.ftp.mlsd()), "colisão")
    try:
        site.create(tmp, after)
        require(site.read(RULE) == before, "regra concorrente")
        site.ftp.rename(tmp, RULE)
        require(site.read(RULE) == after, "regra aplicada")
    finally:
        if tmp in dict(site.ftp.mlsd()) and site.read(tmp) == after:
            site.ftp.delete(tmp)


def change_routes(plan, files, site, read_public, restore):
    stage("rotas: origem e par anterior")
    require(plan["build"] == 50 and plan["version"] == "0.1.0", "edição não prevista")
    index = site.read(INDEX)
    assoc = declaration(plan)
    require(sha(index) == plan["previous_index"] and assoc and site.link_state() == assoc
            and site.read(CONFIG) == files[CONFIG], "base")
    stage("rotas: regra anterior")
    require(dict(site.ftp.mlsd())[RULE]["type"] == "file", "tipo")
    before = site.read(RULE)
    suffix = b"\n" + (ROOT / "invite-routes.htaccess").read_bytes()
    after = before.removesuffix(suffix) if restore else before + suffix
    expected = (MERGED, PRIOR) if restore else (PRIOR, MERGED)
    require((sha(before), sha(after)) == expected, "base ou trecho divergente")

    def verify():
        require(site.read(INDEX) == index == read_public(INDEX) and
                site.read(CONFIG) == files[CONFIG] == read_public(CONFIG) and
                site.link_state() == assoc == read_public(PATH), "deriva")

    if not restore:
        verify()
    stage("rotas: renomear e conferir")
    try:
        swap_rule(site, before, after)
        verify()
        if not restore:
            verify_invite_routes(read_public, index)
    except Exception:
        if not restore and site.read(RULE) == after:
            swap_rule(site, after, before)
            verify()
            print("Regra anterior restaurada.")
        raise


def check_target(plan, files, site):
    stage("índice e configuração anteriores")
    before = site.read(INDEX)
    require(sha(before) == plan["previous_index"] and public(INDEX) == before, "anterior")
    require(site.read(CONFIG) == files[CONFIG] == public(CONFIG), "configuração")
    links_before(plan, site, public, before, "conferir")
    stage("ensaio de troca e retorno em nomes descartáveis")
    a, b = (secrets.token_bytes(16).hex().encode() for _ in range(2))
    prefix = "connect-check-" + secrets.token_hex(16)
    names = [prefix + str(i) + ".txt" for i in range(3)]
    require(not set(names).intersection(dict(site.ftp.mlsd())), "nomes ocupados")
    try:
        for n, data in zip(names, (a, b, a)):
            site.create(n, data)
        for n, data in zip(names[1:], (b, a)):
            site.ftp.rename(n, names[0])
            require(site.read(names[0]) == data, "rename")
    finally:
        present = dict(site.ftp.mlsd())
        for n in names:
            if n in present and site.read(n) in (a, b):
                site.ftp.delete(n)
    require(not set(names).intersection(dict(site.ftp.mlsd())), "limpeza")
    require(site.read(INDEX) == before and site.read(CONFIG) == files[CONFIG], "deriva")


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

    def link_state(self):
        folder, name = PATH.split("/")
        # A hidden or absent folder is not assumed writable. Never create a
        # directory or follow a link to another site.
        require(dict(self.ftp.mlsd()).get(folder, {}).get("type") == "dir", "pasta .well-known")
        entry = dict(self.ftp.mlsd(folder)).get(name)
        if entry is None:
            return None
        require(entry["type"] == "file", "tipo associação")
        return self.read(PATH)

    def remove_link(self, data):
        require(self.link_state()==data, "associação concorrente")
        self.ftp.delete(PATH)
        require(self.link_state() is None, "retorno associação")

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
    data = declaration(plan)
    links_before(plan, site, read_public, before, mode)
    owned = data is not None and plan["app_links"]["previous"] == "absent"
    if mode == "publicar":
        site.create("connect-previous-" + plan["previous_index"] + ".html", old)
        for path in assets(plan):
            stage("ativo estático " + path.rsplit(".", 1)[1])
            site.create(path, files[path])
            require(read_public(path) == files[path], "ativo público")
    require(site.read(CONFIG) == files[CONFIG], "configuração alterada")
    created = False
    try:
        stage("troca do índice")
        site.replace(before, after)
        require(read_public(INDEX) == after and read_public(CONFIG) == files[CONFIG], "verificação final")
        if data is None and "invite_fallback_sha256" in plan and mode == "publicar":
            verify_invite_routes(read_public, after)
        if data is not None:
            if owned and mode == "publicar":
                require(site.link_state() is None, "colisão associação")
                site.create(PATH, data)
                created = True
            elif owned:
                site.remove_link(data)
            links_before(plan, site, read_public, after, "reverter" if mode=="publicar" else "conferir")
    except Exception:
        if created and site.link_state()==data:
            site.remove_link(data)
        # An interrupted rename may already have succeeded. Never overwrite a third version.
        if mode == "publicar" and site.read(INDEX) == after:
            site.replace(after, old)
            require(read_public(INDEX) == old, "reversão pendente")
            print("Índice anterior restaurado e conferido.")
        raise


def main():
    require(os.environ["GITHUB_REPOSITORY"] == REPO
            and os.environ["GITHUB_REF"] == "refs/heads/main"
            and os.environ["GITHUB_EVENT_NAME"] == "workflow_dispatch", "sem habilitação")
    plan = review(os.environ["VERSION"], os.environ["SOURCE_SHA"])
    mode = os.environ["MODE"]
    require(mode == "conferir" or (PROMOTION and mode in ("publicar", "reverter", "rotas", "desfazer-rotas")), "modo")
    require(os.environ["PAIRED_APK_SHA"] == plan["apk_sha256"], "par Android")
    stage("pacote privado")
    files = get_zip(plan)
    user, password = (os.environ[k] for k in ("CONNECT_FTPS_USER", "CONNECT_FTPS_PASSWORD"))
    require(re.fullmatch(r"[a-zA-Z0-9_.-]+connectdeploy", user)
            and password and not (set(password) & set("\r\n")), "identidade")
    stage("resolução e destino conferidos no hPanel")
    require(set(socket.gethostbyname_ex(FTP_ADDRESS)[2]) == {FTP_IP}, "IP divergente")
    with ftplib.FTP_TLS(context=ssl.create_default_context(), timeout=20) as ftp:
        ftp.connect(FTP_IP, 21)
        # The FTP alias routes traffic. Validate the provider name on both TLS channels.
        ftp.host = TLS_NAME
        stage("TLS verificado antes da autenticação")
        ftp.auth()
        stage("autenticação FTPS")
        ftp.login(user, password)
        ftp.prot_p()
        stage("raiz virtual e caminhos de destino")
        verify_scope(ftp)
        site = Site(ftp)
        if mode in ("rotas", "desfazer-rotas"):
            change_routes(plan, files, site, public, mode == "desfazer-rotas")
            print("Rotas conferidas. Índice anterior preservado.")
        elif mode == "conferir":
            check_target(plan, files, site)
            print("Pré-voo concluído sem troca do site.")
        else:
            stage("promoção coordenada" if mode == "publicar" else "retorno")
            promote(plan, files, site, public, mode)
            print("Índice e configuração conferidos. Conferir banner e distribuição do par.")


if __name__ == "__main__":
    try:
        main()
    except Exception as err:
        code = str(err)[:3] if isinstance(err, ftplib.Error) and str(err)[:3].isdigit() else "-"
        sys.exit(f"Interrompido em {STEP} ({type(err).__name__}, {code}). Conferir índice. Não distribuir APK.")
