import app_links as dal
import copy
import io
import json
import os
import unittest
from unittest.mock import patch
from zipfile import ZipFile, ZipInfo
from release import CONFIG, INDEX, ROOT, archive, assets, review, sha
from publish import main, promote


class MemorySite:
    def __init__(self, data):
        self.data = data
        self.changes = []

    def read(self, name):
        return self.data[name]

    def create(self, name, value):
        if self.data.setdefault(name, value) != value:
            raise ValueError("divergente")
        self.changes.append(name)

    def link_state(self):
        return self.data.get(dal.PATH)

    def remove_link(self, data):
        if self.link_state()!=data:
            raise ValueError("drift")
        del self.data[dal.PATH]

    def replace(self, before, after):
        if self.data[INDEX] != before:
            raise ValueError("concorrência")
        self.data[INDEX] = after
        self.changes.append(INDEX)


class Checks(unittest.TestCase):
    def setUp(self):
        self.plan = json.loads((ROOT / "release.json").read_bytes())
        self.production = copy.deepcopy(self.plan)
        self.plan.pop("app_links", None)
        self.plan.pop("invite_fallback_sha256", None)
        self.plan.update(version="0.0.43", build=43)
        self.version = self.plan["version"]
        self.commit = self.plan["commit"]
        css, js = assets(self.plan)
        self.files = {name: name.encode() for name in self.plan["files"]}
        self.files[INDEX] = f'"/{css}" "/{js}"'.encode()
        self.files[js] = self.version.encode()
        self.old = b"original"
        self.site = MemorySite({CONFIG: self.files[CONFIG], INDEX: self.old})
        self.plan["previous_index"] = sha(self.old)
        self.plan["files"] = {p: sha(v) for p, v in self.files.items()}

    def test_scoped_invite_rules(self):
        import publish as pub
        from types import SimpleNamespace
        plan = {**self.production, "previous_index":sha(self.old), "version":"0.1.0", "build":50}
        site = self.site
        base = b"existing rules"
        merged = base + b"\n" + (ROOT / "invite-routes.htaccess").read_bytes()
        site.data.update({dal.PATH:dal.declaration(plan), pub.RULE:base})
        def rename(src, dest):
            self.assertEqual(dest, pub.RULE)
            site.data[dest] = site.data.pop(src)
        site.ftp = SimpleNamespace(mlsd=lambda:{k:{"type":"file"} for k in site.data},
                                   rename=rename, delete=site.data.pop)
        initial = dict(site.data)
        def web(path):
            return self.old if path.startswith("v1/") else site.read(path)
        def run(back=False, read=web):
            pub.change_routes(plan, self.files, site, read, back)
        with self.assertRaises(ValueError):
            run()
        with patch.object(pub, "PRIOR", sha(base)), patch.object(pub, "MERGED", sha(merged)):
            with self.assertRaises(ValueError):
                run(read=lambda k:b"404" if k.startswith("v1/") else web(k))
            self.assertEqual(site.data, initial)
            run()
            self.assertEqual(site.data, {**initial, pub.RULE:merged})
            with self.assertRaises(ValueError):
                run()
            run(True)
            self.assertEqual(site.data, initial)
            site.data[pub.RULE] += b"drift"
            with self.assertRaises(ValueError):
                run()

    def test_release_51(self):
        plan = dict(self.production, version="0.1.1", build=51)
        review(plan["version"], plan["commit"], plan)
        for key in ("app_links", "invite_fallback_sha256"):
            with self.assertRaises(ValueError):
                review(plan["version"], plan["commit"], {k:v for k,v in plan.items() if k != key})
        for build in (1,47,50):
            with self.assertRaises(ValueError):
                review(plan["version"], plan["commit"], dict(plan,build=build))

    def test_release_56(self):
        plan = dict(self.production, version="0.1.6", build=56)
        review(plan["version"], plan["commit"], plan)
        for key in ("app_links", "invite_fallback_sha256"):
            with self.assertRaises(ValueError):
                review(plan["version"], plan["commit"], {k:v for k,v in plan.items() if k != key})
        for build in (5,47,50,51,52,53,54,55):
            with self.assertRaises(ValueError):
                review(plan["version"], plan["commit"], dict(plan,build=build))

    def test_release_55(self):
        plan = dict(self.production, version="0.1.5", build=55)
        review(plan["version"], plan["commit"], plan)
        for key in ("app_links", "invite_fallback_sha256"):
            with self.assertRaises(ValueError):
                review(plan["version"], plan["commit"], {k:v for k,v in plan.items() if k != key})
        for build in (5,47,50,51,52,53,54):
            with self.assertRaises(ValueError):
                review(plan["version"], plan["commit"], dict(plan,build=build))

    def test_release_54(self):
        plan = dict(self.production, version="0.1.4", build=54)
        review(plan["version"], plan["commit"], plan)
        for key in ("app_links", "invite_fallback_sha256"):
            with self.assertRaises(ValueError):
                review(plan["version"], plan["commit"], {k:v for k,v in plan.items() if k != key})
        for build in (4,47,50,51,52,53):
            with self.assertRaises(ValueError):
                review(plan["version"], plan["commit"], dict(plan,build=build))

    def test_release_53(self):
        plan = dict(self.production, version="0.1.3", build=53)
        review(plan["version"], plan["commit"], plan)
        for key in ("app_links", "invite_fallback_sha256"):
            with self.assertRaises(ValueError):
                review(plan["version"], plan["commit"], {k:v for k,v in plan.items() if k != key})
        for build in (3,47,50,51,52):
            with self.assertRaises(ValueError):
                review(plan["version"], plan["commit"], dict(plan,build=build))

    def test_release_52(self):
        plan = dict(self.production, version="0.1.2", build=52)
        review(plan["version"], plan["commit"], plan)
        for key in ("app_links", "invite_fallback_sha256"):
            with self.assertRaises(ValueError):
                review(plan["version"], plan["commit"], {k:v for k,v in plan.items() if k != key})
        for build in (2,47,50,51):
            with self.assertRaises(ValueError):
                review(plan["version"], plan["commit"], dict(plan,build=build))

    def test_review(self):
        p = self.production
        review(p["version"], p["commit"])
        for change in ({"build":47}, {"app_links":{}}, {"invite_fallback_sha256":"0"*64}):
            with self.assertRaises(ValueError):
                review(p["version"], p["commit"], {**p, **change})
        review(self.version, self.commit, self.plan)
        for version, commit in [(self.version + " ", self.commit), (self.version, "0"*40)]:
            with self.assertRaises(ValueError):
                review(version, commit)
        for key, value in [("domain", "example.invalid"), ("directory", "public_html/")]:
            with self.assertRaises(ValueError):
                review(self.version, self.commit, {**self.plan, key: value})
        bad = copy.deepcopy(self.plan)
        bad["files"]["../index.html"] = sha(b"outside")
        with self.assertRaises(ValueError):
            review(self.version, self.commit, bad)

    def test_exact_invite_probe(self):
        from email.message import Message
        from publish import public
        path = dal.ROUTES[0].lstrip("/").replace(".", "0")
        with patch("publish.build_opener") as build:
            request = build.return_value.open
            response = request.return_value.__enter__.return_value
            response.status = 200
            response.headers = Message()
            response.headers["Content-Type"] = "text/html; charset=UTF-8"
            response.headers["Cache-Control"] = "private, no-store"
            response.read.return_value = self.old
            self.assertEqual(public(path), self.old)
            request.assert_called_once_with("https://" + dal.DOMAIN + "/" + path, timeout=15)
            response.headers.replace_header("Cache-Control", "public, max-age=3600")
            with self.assertRaisesRegex(ValueError, "cache convite"):
                public(path)
            response.headers.replace_header("Content-Type", "text/plain")
            with self.assertRaisesRegex(ValueError, "MIME convite"):
                public(path)

    def test_web_invites_independent_of_android(self):
        self.plan["invite_fallback_sha256"] = sha((ROOT / "invite-routes.htaccess").read_bytes())
        review(self.version, self.commit, self.plan)
        with self.assertRaises(ValueError):
            review(self.version, self.commit, {**self.plan, "invite_fallback_sha256": "0"*64})
        routes = [r.lstrip("/").replace(".", "0") for r in dal.ROUTES]
        def read(path):
            return self.site.read(INDEX if path in routes else path)
        def deploy(mode, reader):
            promote(self.plan, self.files, self.site, reader, mode)
        for path in routes:
            with self.assertRaisesRegex(ValueError, "fallback"):
                deploy("publicar", lambda p: b"404" if p == path else read(p))
        self.assertFalse(self.site.changes)
        with self.assertRaisesRegex(ValueError, "fallback"):
            deploy("publicar", lambda p: self.old if p == routes[1] else read(p))
        self.assertEqual(self.site.read(INDEX), self.old)
        deploy("publicar", read)
        self.assertEqual(self.site.read(INDEX), self.files[INDEX])
        deploy("reverter", self.site.read)
        self.assertEqual(self.site.read(INDEX), self.old)
        self.assertNotIn(".htaccess", self.site.changes)
        self.assertNotIn(dal.PATH, self.site.changes)

    def test_zip(self):
        for extra in (False, True):
            stream = io.BytesIO()
            with ZipFile(stream, "w") as z:
                dirs = {"/".join(p.split("/")[:i]) + "/" for p in self.files for i in range(1, p.count("/") + 1)}
                for name in [*dirs, *self.files]:
                    info = ZipInfo(name)
                    info.external_attr = (0o40755 if name in dirs else 0o100644) << 16
                    z.writestr(info, self.files.get(name, b""))
                if extra:
                    z.writestr("unexpected", b"unexpected")
            content = stream.getvalue()
            self.plan["web_sha256"] = sha(content)
            if extra:
                with self.assertRaises(ValueError):
                    archive(self.plan, content)
            else:
                self.assertEqual(archive(self.plan, content), self.files)
                with self.assertRaises(ValueError):
                    archive(self.plan, content + b"x")

    def test_reversible(self):
        promote(self.plan, self.files, self.site, self.site.read, "publicar")
        self.assertEqual(self.site.read(INDEX), self.files[INDEX])
        self.assertEqual(self.site.changes[-1], INDEX)
        promote(self.plan, self.files, self.site, self.site.read, "reverter")
        self.assertEqual(self.site.read(INDEX), self.old)
        self.assertNotIn(CONFIG, self.site.changes)

    def test_drift(self):
        self.site.data[CONFIG] = b"other"
        with self.assertRaises(ValueError):
            promote(self.plan, self.files, self.site, self.site.read, "publicar")
        self.assertEqual(self.site.changes, [])

    def test_rollback(self):
        def stale(path):
            if path == INDEX and self.site.read(path) != self.old:
                return b"stale"
            return self.site.read(path)
        with self.assertRaises(ValueError):
            promote(self.plan, self.files, self.site, stale, "publicar")
        self.assertEqual(self.site.read(INDEX), self.old)
        self.assertEqual(self.site.changes.count(INDEX), 2)

    def test_connect_public_statement(self):
        # Reproduce the file already served by Connect, including its CRLF bytes.
        pin = "a1f3d659d3e2731acd06b7f2daf47b09e44b47c46b810ce2531d3e99c2056102"
        self.assertEqual(dal.APPROVED, {pin})
        expected = "7348db2adf963153020f03d78a15676572e64c68c0ec321643a208886a9f8476"
        self.plan["app_links"] = dict(certificate_sha256=pin, previous="identical", sha256=expected)
        self.assertEqual(sha(dal.declaration(self.plan)), expected)

    def test_link_policy(self):
        with self.assertRaises(ValueError):
            dal.render("ab"*32)
        with patch.object(dal,"APPROVED",{dal.DEBUG}):
            with self.assertRaises(ValueError):
                dal.render(dal.DEBUG)

    @patch.object(dal,"APPROVED",{"ab"*32})
    def test_links(self):
        from urllib.error import HTTPError
        data=dal.render("ab"*32)
        item=json.loads(data)[0]
        self.assertEqual(item["relation"],["delegate_permission/common.handle_all_urls"])
        self.assertEqual(item["target"],dict(namespace="android_app",
            package_name="com.resicheck.connect.pendingonlinephone",
            sha256_cert_fingerprints=[":".join(["AB"]*32)]))
        self.plan["app_links"]=dict(certificate_sha256="ab"*32,previous="absent",sha256=sha(data))
        def web(path):
            if path.startswith("v1/membership-invites/"):
                return self.site.read(INDEX)
            if path==dal.PATH and not self.site.link_state():
                raise HTTPError("",404,"",{},None)
            return self.site.read(path)
        def cut(mode="publicar",read=web):
            promote(self.plan,self.files,self.site,read,mode)
        self.site.data[dal.PATH]=b"unrelated"
        with self.assertRaises(ValueError):
            cut()
        self.assertFalse(self.site.changes)
        del self.site.data[dal.PATH]
        with self.assertRaises(ValueError):
            cut(read=lambda path:b"wrong" if path==dal.PATH and self.site.link_state() else web(path))
        self.assertEqual(self.site.read(INDEX),self.old)
        self.assertIsNone(self.site.link_state())
        cut()
        self.assertEqual(self.site.link_state(),data)
        cut("reverter")
        self.assertIsNone(self.site.link_state())
        self.site.data[dal.PATH]=data
        self.plan["app_links"]["previous"]="identical"
        cut()
        cut("reverter")
        self.assertEqual(self.site.link_state(),data)

    @patch.object(dal, "APPROVED", {"ab"*32})
    def test_rotation_never_delegates_to_old_or_unreviewed_cert(self):
        pin = "ab"*32
        self.assertEqual(dal.approved_successor(dal.DEBUG, pin), pin)
        for old, new in [(pin, dal.DEBUG), ("cd"*32, pin), (dal.DEBUG, "cd"*32)]:
            with self.assertRaises(ValueError):
                dal.approved_successor(old, new)
        self.assertEqual(json.loads(dal.render(pin))[0]["target"]["sha256_cert_fingerprints"],
                         [bytes.fromhex(pin).hex(":").upper()])

    def test_phone_manifest_scopes_both_routes_to_privacy_activity(self):
        info = (f"package: name='{dal.PACKAGE}' versionCode='44' versionName='test'\n"
                "sdkVersion:'24'\ntargetSdkVersion:'36'")
        xml = """      E: activity (line=1)
        A: android:name(1)="com.resicheck.connect.demo.PrivacyActivity"
        A: android:exported(2)=(type 0x12)0xffffffff
        A: android:launchMode(3)=(type 0x10)0x2
        E: intent-filter (line=2)
          A: android:autoVerify(4)=(type 0x12)0xffffffff
          E: action (line=3)
            A: android:name(1)="android.intent.action.VIEW"
          E: category (line=4)
            A: android:name(1)="android.intent.category.BROWSABLE"
          E: category (line=5)
            A: android:name(1)="android.intent.category.DEFAULT"
"""
        for route in dal.ROUTES:
            xml += f"""          E: data (line=6)
            A: android:scheme(5)="https"
            A: android:host(6)="{dal.DOMAIN}"
            A: android:pathPattern(7)="{route}"
"""
        dal.check_manifest(info, xml)
        for old, new in [("https","http"),("PrivacyActivity","OtherActivity"),
                         ("staff/","patient/"),("pathPattern","pathPrefix"),
                         ("autoVerify","ignored"),(dal.DOMAIN,"qa."+dal.DOMAIN)]:
            with self.assertRaises(ValueError):
                dal.check_manifest(info, xml.replace(old, new))
        with self.assertRaises(ValueError):
            dal.check_manifest(info.replace("'44'", "'43'"), xml)

    def test_no_connection_without_provisioning(self):
        with patch.dict(os.environ, {}, clear=True), patch("publish.ftplib.FTP_TLS") as connect:
            with self.assertRaises((ValueError, KeyError)):
                main()
            connect.assert_not_called()


if __name__ == "__main__":
    unittest.main()
