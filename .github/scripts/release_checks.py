import argparse
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tarfile
import tempfile

NAME = "magpie-routing-map"
REPO = f"ren2019/{NAME}"
URL = f"https://github.com/{REPO}"
REGISTRY = "https://registry.npmjs.org/"
VERSION = re.compile(r"((?:0|[1-9][0-9]*)(?:\.(?:0|[1-9][0-9]*)){2})(?:-preview\.([1-9][0-9]*))?")


def require(condition, message):
    if not condition:
        raise ValueError(message)


def channel(version):
    require(VERSION.fullmatch(version), f"Invalid version: {version}. Expected X.Y.Z or X.Y.Z-preview.N (N >= 1)")
    return "next" if "-" in version else "latest"


def identity(pkg, ref=None):
    require(pkg["name"] == NAME and pkg["repository"]["url"] == f"git+{URL}.git", "Wrong package or repository")
    version = pkg["version"]
    channel(version)
    if ref is not None:
        require(ref == f"refs/tags/npm-v{version}", "Tag and package version differ")
    return version


def registry():
    raw = subprocess.check_output([
        "curl", "-fsS", "--retry", "3", "--retry-all-errors", "--max-time", "20",
        "-H", "Cache-Control: no-cache", REGISTRY + NAME,
    ])
    meta = json.loads(raw)
    require(meta["name"] == NAME and meta["versions"], "Invalid registry response")
    return meta


def stable(versions):
    return max((v for v in versions if VERSION.fullmatch(v) and "-" not in v),
               key=lambda v: tuple(map(int, v.split("."))))


def next_preview(target, versions):
    numbers = [int(m[2]) for v in versions if (m := VERSION.fullmatch(v)) and m[1] == target and m[2]]
    return f"{target}-preview.{max(numbers, default=0) + 1}"


def candidate(version, versions):
    track = channel(version)
    require(version not in versions, f"{version} already published")
    target = version.split("-")[0]
    last = stable(versions)
    require(tuple(map(int, target.split("."))) > tuple(map(int, last.split("."))),
            f"Target must be newer than {last}")
    if track == "next":
        expected = next_preview(target, versions)
        require(version == expected, f"Expected {expected}")


def integrity(path):
    return "sha512-" + base64.b64encode(hashlib.sha512(path.read_bytes()).digest()).decode()


def check_archive(path, version, expected_sri=None, *, cwd=".", revision="HEAD"):
    def blob(name):
        return subprocess.check_output(["git", "show", f"{revision}:{name}"], cwd=cwd)

    manifest = json.loads(blob("package.json"))
    require(identity(manifest) == version, "Wrong archive version")
    expected = {"package/" + name for name in [*manifest["files"], "package.json", "README.md", "LICENSE"]}
    with tarfile.open(path, "r:gz") as archive:
        for item in archive:
            require(item.isfile() and item.name in expected, f"Unexpected archive entry: {item.name!r}")
            expected.remove(item.name)
            data = blob(item.name.removeprefix("package/"))
            require(item.size == len(data) and archive.extractfile(item).read() == data, f"Changed: {item.name}")
    require(not expected, f"Missing: {sorted(expected)}")
    sri = integrity(path)
    require(expected_sri is None or sri == expected_sri, "Archive integrity mismatch")
    return sri


def check_proof(statement, version, sri, sha, run_id=None):
    digest = base64.b64decode(sri.removeprefix("sha512-"), validate=True).hex()
    require(statement["predicateType"] == "https://slsa.dev/provenance/v1" and
            statement["subject"] == [{"name": f"pkg:npm/{NAME}@{version}", "digest": {"sha512": digest}}],
            "Wrong provenance subject")
    ref = f"refs/tags/npm-v{version}"
    definition = statement["predicate"]["buildDefinition"]
    require(definition["externalParameters"]["workflow"] == {
        "repository": URL, "ref": ref, "path": ".github/workflows/publish.yml",
    }, "Unexpected publishing workflow")
    require(any(d["uri"] == f"git+{URL}@{ref}" and d["digest"].get("gitCommit") == sha
                for d in definition["resolvedDependencies"]), "Wrong source commit")
    invocation = statement["predicate"]["runDetails"]["metadata"]["invocationId"]
    match = re.fullmatch(re.escape(URL) + r"/actions/runs/([0-9]+)/attempts/[0-9]+", invocation)
    require(match and (not run_id or match[1] == str(run_id)), "Wrong publishing run")
    return match[1]


def verify_published(meta, version, sri, sha, run_id=None, *, current=True):
    record = meta["versions"][version]
    require(identity(record) == version and record["dist"]["integrity"] == sri, "Wrong registry package or integrity")
    require(record["_npmUser"]["trustedPublisher"]["id"] == "github", "Missing GitHub trusted publisher")
    if current:
        require(meta["dist-tags"].get(channel(version)) == version, "Unexpected dist-tag")
    with tempfile.TemporaryDirectory() as work:
        Path(work, "package.json").write_text('{"name":"release-audit","version":"0.0.0","private":true}')
        def npm(*args):
            return subprocess.check_output(["npm", *args, "--registry=" + REGISTRY, "--ignore-scripts",
                                            "--prefer-online"], cwd=work, timeout=180)
        npm("install", "--no-fund", "--no-audit", "--package-lock=true", f"{NAME}@{version}")
        lock = json.loads(Path(work, "package-lock.json").read_text())
        require(lock["packages"][f"node_modules/{NAME}"]["integrity"] == sri, "Installed bytes differ")
        audit = json.loads(npm("audit", "signatures", "--include-attestations", "--json"))
    require(not audit["invalid"] and not audit["missing"], "Unverified npm signatures")
    verified_package, = [p for p in audit["verified"] if p["name"] == NAME and p["version"] == version]
    provenance, = [a for a in verified_package["attestationBundles"]
                   if a["predicateType"] == "https://slsa.dev/provenance/v1"]
    statement = json.loads(base64.b64decode(provenance["bundle"]["dsseEnvelope"]["payload"], validate=True))
    return check_proof(statement, version, sri, sha, run_id)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("operation", choices=["candidate", "pack", "published"])
    args = parser.parse_args()
    env = os.environ
    if args.operation == "published":
        verify_published(registry(), env["VERSION"], env["INTEGRITY"], env["GITHUB_SHA"], env["GITHUB_RUN_ID"])
        return
    ref = env["GITHUB_REF"] if env.get("GITHUB_EVENT_NAME") == "push" else None
    version = identity(json.loads(Path("package.json").read_text()), ref)
    if args.operation == "candidate":
        candidate(version, registry()["versions"])
        print(f"version={version}\nchannel={channel(version)}")
    else:
        print("integrity=" + check_archive(Path("package.tgz"), version))


if __name__ == "__main__":
    try:
        main()
    except (ValueError, KeyError, OSError, subprocess.SubprocessError) as exc:
        sys.exit(f"Release check failed: {exc}")
