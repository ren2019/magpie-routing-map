import base64
import copy
import hashlib
import io
import json
from pathlib import Path
import subprocess
import sys
import tarfile
from tempfile import TemporaryDirectory
from unittest import TestCase

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / ".github/scripts"))
import release_checks as checks


class ReleasePolicyTest(TestCase):
    def test_version_sequence(self):
        versions = ["0.0.0-stage", "0.9.0", "0.10.0", "0.11.0-preview.2", "0.11.0-preview.10"]
        for v in ("0.9.1", "0.10.0", "0.10.0-preview.1", "0.11.0-preview.10", "0.11.0-preview.12",
                  "0.11.0-preview.0", "0.11.0-preview.01", "0.11.0-rc.1", "0.011.0", "1.2.3\n"):
            with self.subTest(v=v), self.assertRaises(ValueError):
                checks.candidate(v, versions)
        for v in ("0.11.0-preview.11", "0.11.0", "0.10.1-preview.1", "1.0.0"):
            checks.candidate(v, versions)
        self.assertEqual(checks.channel("0.11.0"), "latest")
        self.assertEqual(checks.channel("0.11.0-preview.11"), "next")

    def test_tag_identity(self):
        pkg = dict(name=checks.NAME, version="1.0.0", repository={"url": f"git+{checks.URL}.git"})
        self.assertEqual(checks.identity(pkg, "refs/tags/npm-v1.0.0"), "1.0.0")
        with self.assertRaises(ValueError):
            checks.identity(pkg, "refs/tags/npm-v1.0.1")
        with self.assertRaises(ValueError):
            checks.identity({**pkg, "name": "other"})

    def test_provenance_binds_all_inputs(self):
        sha = "a" * 40
        ref = "refs/tags/npm-v1.0.0"
        digest = hashlib.sha512(b"bytes").digest()
        sri = "sha512-" + base64.b64encode(digest).decode()
        definition = {
            "externalParameters": {"workflow": {
                "repository": checks.URL, "ref": ref, "path": ".github/workflows/publish.yml"}},
            "resolvedDependencies": [{"uri": f"git+{checks.URL}@{ref}", "digest": {"gitCommit": sha}}],
        }
        proof = {
            "predicateType": "https://slsa.dev/provenance/v1",
            "subject": [{"name": f"pkg:npm/{checks.NAME}@1.0.0", "digest": {"sha512": digest.hex()}}],
            "predicate": {"buildDefinition": definition, "runDetails": {"metadata": {
                "invocationId": f"{checks.URL}/actions/runs/42/attempts/1"}}},
        }
        self.assertEqual(checks.check_proof(proof, "1.0.0", sri, sha, 42), "42")
        for version, integrity, commit, run in [
                ("1.0.1", sri, sha, 42), ("1.0.0", "sha512-YQ==", sha, 42),
                ("1.0.0", sri, "b"*40, 42), ("1.0.0", sri, sha, 41)]:
            with self.assertRaises(ValueError):
                checks.check_proof(proof, version, integrity, commit, run)
        for field in ("path", "repository", "ref"):
            bad = copy.deepcopy(proof)
            bad["predicate"]["buildDefinition"]["externalParameters"]["workflow"][field] += "-other"
            with self.assertRaises(ValueError):
                checks.check_proof(bad, "1.0.0", sri, sha)

    def test_archive_bytes_and_members(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            pkg = dict(name=checks.NAME, version="1.0.0", repository={"url": f"git+{checks.URL}.git"}, files=[])
            files = {"package.json": json.dumps(pkg).encode(), "LICENSE": b"ok", "README.md": b"ok"}
            for name, data in files.items():
                (root / name).write_bytes(data)
            for args in (["init", "-q"], ["add", "."], ["-c", "user.name=Test", "-c", "user.email=t@example.org",
                                                      "commit", "--no-gpg-sign", "-qm", "test"]):
                subprocess.run(["git", *args], cwd=root, check=True)
            path = root / "package.tgz"
            def write(entries):
                with tarfile.open(path, "w:gz") as tar:
                    for name, data in entries:
                        item = tarfile.TarInfo("package/" + name)
                        item.size = len(data)
                        tar.addfile(item, io.BytesIO(data))
            entries = list(files.items())
            write(entries)
            checks.check_archive(path, "1.0.0", checks.integrity(path), cwd=root)
            with self.assertRaises(ValueError):
                checks.check_archive(path, "1.0.0", "wrong", cwd=root)
            for changes in ([], [("README.md", b"no")], entries[-1:] * 2, [("../secret", b"ok")]):
                write(entries[:-1] + changes)
                with self.assertRaises(ValueError):
                    checks.check_archive(path, "1.0.0", cwd=root)
