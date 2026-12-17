"""Isolated loopback smoke. No DNS, account, real invite, FTPS or installed service."""
import http.client
import os
from pathlib import Path
import shutil
import socket
import ssl
import subprocess
import tempfile
import time
import unittest
from urllib.parse import urlsplit

from release import DOMAIN, CONFIG, INDEX, ROOT
from publish import verify_invite_routes

APACHE = os.environ.get("APACHE_BIN")
MODULES = os.environ.get("APACHE_MODULES")
WEB = os.environ.get("CONNECT_QA_WEB")
LOCAL = "127.0.0.1"
ID1 = "20900000-0000-4000-8000-000000000001"
ID2 = "20900000-0000-4000-8000-000000000003"


@unittest.skipUnless(APACHE and MODULES and WEB, "set APACHE_BIN, APACHE_MODULES and CONNECT_QA_WEB")
class InviteRoutes(unittest.TestCase):
    def test_real_httpd(self):
        self.assertNotEqual(os.getuid(), 0)
        with tempfile.TemporaryDirectory(prefix="connect-web-") as tmp:
            root = Path(tmp)
            site = root / "www"
            site.mkdir()
            for name in (INDEX, CONFIG, "app.js", "candidate.css"):
                shutil.copyfile(Path(WEB) / name, site / name)
            index = (site / INDEX).read_bytes()
            for name in ("app.js", "candidate.css"):
                self.assertIn(f'"/{name}"'.encode(), index)
            with socket.socket() as sock:
                sock.bind((LOCAL, 0))
                port = sock.getsockname()[1]
            subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes",
                            "-days", "1", "-subj", "/CN=localhost", "-addext", "subjectAltName=IP:127.0.0.1",
                            "-keyout", "local.key", "-out", "local.crt"], cwd=root, check=True,
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            ctx = ssl.create_default_context(cafile=str(root / "local.crt"))
            modules = ("mpm_event", "authz_core", "dir", "mime", "headers", "rewrite", "ssl")
            config = "\n".join(f'LoadModule {m}_module "{MODULES}/mod_{m}.so"' for m in modules)
            (root / "mime.types").write_text("text/html html\ntext/css css\napplication/javascript js\napplication/json json\n")
            (root / "qa.conf").write_text(config + f"""
ServerName {DOMAIN}
Listen {LOCAL}:{port}
PidFile "{root}/httpd.pid"
ErrorLog "{root}/error.log"
TypesConfig "{root}/mime.types"
SSLEngine on
SSLCertificateFile "{root}/local.crt"
SSLCertificateKeyFile "{root}/local.key"
DocumentRoot "{site}"
<Directory "{site}">
    Options FollowSymLinks
    AllowOverride FileInfo
    Require all granted
    DirectoryIndex index.html
    <FilesMatch "\\.(html|json)$">
        Header set Cache-Control "no-store"
    </FilesMatch>
    <FilesMatch "\\.(css|js)$">
        Header set Cache-Control "public, max-age=3600"
    </FilesMatch>
</Directory>
""")
            cmd = [APACHE, "-d", str(root), "-f", str(root / "qa.conf")]
            subprocess.run(cmd + ["-t"], check=True)
            proc = subprocess.Popen(cmd + ["-X"], cwd=root, start_new_session=True)
            try:
                def request(path, host=DOMAIN, method="GET"):
                    conn = http.client.HTTPSConnection(LOCAL, port, context=ctx, timeout=4)
                    try:
                        conn.request(method, path, headers={"Host": host})
                        res = conn.getresponse()
                        self.assertIsNone(res.getheader("Location"))
                        return res.status, res.getheader("Cache-Control"), res.getheader("Content-Type"), res.read()
                    finally:
                        conn.close()

                for _ in range(100):
                    if proc.poll() is not None:
                        self.fail((root / "error.log").read_text()[-400:])
                    try:
                        baseline = request("/")
                        break
                    except ConnectionRefusedError:
                        time.sleep(.03)
                else:
                    self.fail("httpd failed to start")
                self.assertEqual(baseline, (200, "no-store", "text/html", index))
                resources = {"/" + n: request("/" + n) for n in (CONFIG, "candidate.css", "app.js")}
                for path, result in resources.items():
                    self.assertEqual(result[0], 200)
                    self.assertEqual(result[3], (site / path[1:]).read_bytes())
                paths = []
                for kind in ("staff", "patient"):
                    link = f"https://{DOMAIN}/v1/membership-invites/{kind}/{ID1}/{ID2}#token=" + "ab"*32
                    paths.append(urlsplit(link).path)
                for path in paths:
                    self.assertEqual(request(path)[0], 404)
                rule = site / ".htaccess"
                rule.write_bytes((ROOT / "invite-routes.htaccess").read_bytes())
                for path in paths:
                    self.assertEqual(request(path), baseline)  # direct
                    self.assertEqual(request(path), baseline)  # reload before JS scrubs the URL
                    self.assertEqual(request(path, method="HEAD"), (200, *baseline[1:3], b""))
                    self.assertEqual(request(path, host="other.invalid")[0], 404)
                    self.assertNotEqual(request(path, method="POST")[0], 200)
                    for unknown in (path + "/", path + "/extra", path[:-1], path + "?extra=1"):
                        self.assertEqual(request(unknown)[0], 404)
                verify_invite_routes(lambda p: request("/" + p)[3], index)
                for path in ("/nao-existe", "/_expo/ausente.js", "/.well-known/assetlinks.json",
                             "/v1/membership-invites/", paths[0].replace("staff", "manager")):
                    self.assertEqual(request(path)[0], 404)
                for path, before in resources.items():
                    self.assertEqual(request(path), before)
                self.assertEqual(request("/"), baseline)
                # An existing resource at a matching path must still win.
                existing = site / paths[0][1:]
                existing.parent.mkdir(parents=True)
                existing.write_bytes(b"fixture")
                self.assertEqual(request(paths[0])[3], b"fixture")
                existing.unlink()
                rule.unlink()
                for path in paths:
                    self.assertEqual(request(path)[0], 404)
                self.assertEqual(request("/"), baseline)
            finally:
                if proc.poll() is None:
                    proc.terminate()
                proc.wait(timeout=6)


if __name__ == "__main__":
    unittest.main()
