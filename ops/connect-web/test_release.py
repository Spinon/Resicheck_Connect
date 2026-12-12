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

    def replace(self, before, after):
        if self.data[INDEX] != before:
            raise ValueError("concorrência")
        self.data[INDEX] = after
        self.changes.append(INDEX)


class Checks(unittest.TestCase):
    def setUp(self):
        self.plan = json.loads((ROOT / "release.json").read_bytes())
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

    def test_review(self):
        review(self.version, self.commit)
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

    def test_no_connection_without_provisioning(self):
        with patch.dict(os.environ, {}, clear=True), patch("publish.ftplib.FTP_TLS") as connect:
            with self.assertRaises((ValueError, KeyError)):
                main()
            connect.assert_not_called()


if __name__ == "__main__":
    unittest.main()
