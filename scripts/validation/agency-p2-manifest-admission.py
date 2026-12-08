#!/usr/bin/env python3
"""Check committed migration bytes; never execute candidate files or access databases."""
import ast
import hashlib
import json
import pathlib
import re
import subprocess
import sys

MANIFEST = "db/migrations.sha256.json"
PREFIX = "db/migrations/"
INFRA_PREFIXES = (".github/workflows/", "docs/", "scripts/validation/", "scripts/e2e/")
OPERATIONAL_BRANCHES = {
    "feat/p0-domain-foundation", "feat/p0-foundation",
    "fix/p2-custody-binding-contract-20261201", "fix/peos-combined-p2-20261203",
    "fix/peos-p0-main-reconcile-20261203", "audit/p0-integral-20261202",
    "audit/peos-chain-consolidated-20261204",
}


class Blocked(ValueError):
    pass


def require(ok, code):
    if not ok:
        raise Blocked(code)


def git(*args, cwd=None):
    return subprocess.check_output(["git", *args], stderr=subprocess.DEVNULL, timeout=45, cwd=cwd)


def tree(ref, cwd=None):
    require(re.fullmatch(r"[0-9a-f]{40}", ref), "INVALID_COMMIT")
    require(git("rev-parse", "--verify", ref + "^{commit}", cwd=cwd).decode().strip() == ref,
            "COMMIT_MISMATCH")
    entries = {}
    for record in git("ls-tree", "-rz", "--full-tree", "-r", ref, cwd=cwd).split(b"\0"):
        if not record:
            continue
        metadata, name = record.split(b"\t", 1)
        mode, kind, sha = metadata.decode("ascii").split()
        path = name.decode("utf-8")
        require(path not in entries, "DUPLICATE_TREE_PATH")
        entries[path] = (mode, kind, sha)
    return entries


def regular(entry):
    return bool(entry and entry[0] == "100644" and entry[1] == "blob"
                and re.fullmatch(r"[0-9a-f]{40}", entry[2]))


def blob(entry):
    require(regular(entry), "NON_REGULAR_BLOB")
    return git("cat-file", "blob", entry[2])


def unique_pairs(pairs):
    result = {}
    for key, value in pairs:
        require(key not in result, "DUPLICATE_JSON_KEY")
        result[key] = value
    return result


def trusted_hashes():
    # In protected dispatch this file belongs to the reviewed main checkout.
    # Parse literals only; never import or run source from the candidate tree.
    path = pathlib.Path(__file__).with_name("agency-p2-runtime.py")
    matches = [node.value for node in ast.parse(path.read_text()).body
               if isinstance(node, ast.Assign)
               and any(isinstance(t, ast.Name) and t.id == "EXPECTED_MIGRATIONS"
                       for t in node.targets)]
    require(len(matches) == 1, "TRUSTED_POLICY_MISSING")
    expected = ast.literal_eval(matches[0])
    require(isinstance(expected, dict) and set(expected) == {f"{i:04}" for i in range(1, 9)}
            and all(isinstance(x, str) and re.fullmatch(r"[0-9a-f]{64}", x)
                    for x in expected.values()), "TRUSTED_POLICY_REJECTED")
    return expected


def infrastructure_only(entries):
    return bool(entries) and all(
        regular(entry) and (path == "README.md" or path.startswith(INFRA_PREFIXES))
        for path, entry in entries.items()
    )


def verify(entries, baseline, expected, read, *, require_operational, branch):
    require(bool(entries), "EMPTY_TREE")
    operational = (require_operational or branch in OPERATIONAL_BRANCHES
                   or not infrastructure_only(entries)
                   or (baseline is not None and not infrastructure_only(baseline)))
    if not operational:
        require(MANIFEST not in entries and not any(p.startswith(PREFIX) for p in entries),
                "INFRA_SCOPE_REJECTED")
        return "INFRASTRUCTURE_ONLY_NO_MIGRATION_ATTESTATION"
    require(regular(entries.get(MANIFEST)), "MIGRATION_MANIFEST_MISSING_OR_INVALID")
    manifest = json.loads(read(entries[MANIFEST]), object_pairs_hook=unique_pairs)
    require(isinstance(manifest, dict) and set(manifest) == set(expected),
            "MIGRATION_VERSION_MISMATCH")
    seen = set()
    for version, digest in expected.items():
        entry = manifest[version]
        require(isinstance(entry, dict) and set(entry) == {"file", "sha256"},
                "MANIFEST_ENTRY_REJECTED")
        path = entry["file"]
        require(isinstance(path, str)
                and re.fullmatch(PREFIX + version + r"_[a-z0-9_]+\.sql", path)
                and path not in seen and regular(entries.get(path)),
                "MIGRATION_PATH_OR_MODE_REJECTED")
        require(entry["sha256"] == digest, "MANIFEST_HASH_MISMATCH")
        require(hashlib.sha256(read(entries[path])).hexdigest() == digest,
                "MIGRATION_BYTES_MISMATCH")
        seen.add(path)
    require({p for p in entries if p.startswith(PREFIX)} == seen,
            "EXTRA_OR_MISSING_MIGRATION_FILE")
    return "PASS_EXECUTOR_MIGRATION_SOURCE_HASHES"


def selftest():
    payloads = {f"{i:04}": f"-- synthetic migration {i}\n".encode() for i in range(1, 9)}
    expected = {k: hashlib.sha256(v).hexdigest() for k, v in payloads.items()}
    data = {}
    entries = {}
    manifest = {}
    for i, (version, value) in enumerate(payloads.items(), 1):
        path = PREFIX + version + "_test.sql"
        sha = f"{i:040x}"
        entries[path] = ("100644", "blob", sha)
        data[sha] = value
        manifest[version] = {"file": path, "sha256": expected[version]}
    key = "a" * 40
    entries[MANIFEST] = ("100644", "blob", key)
    data[key] = json.dumps(manifest).encode()
    infra = {"README.md": ("100644", "blob", "b" * 40)}

    def check(t, b=None, force=False, branch="audit/test", blobs=None):
        return verify(t, b, expected, lambda entry: (data if blobs is None else blobs)[entry[2]],
                      require_operational=force, branch=branch)

    require(check(entries, force=True) == "PASS_EXECUTOR_MIGRATION_SOURCE_HASHES", "SELFTEST_VALID")
    require(check(infra) == "INFRASTRUCTURE_ONLY_NO_MIGRATION_ATTESTATION",
            "SELFTEST_INFRA")
    rejected = 0

    def reject(t, b=None, force=False, branch="audit/test", blobs=None):
        nonlocal rejected
        try:
            check(t, b, force, branch, blobs)
        except (Blocked, ValueError):
            rejected += 1
        else:
            raise Blocked("SELFTEST_INVALID_ACCEPTED")

    reject(infra, force=True)
    reject(infra, b=entries)
    reject(infra, branch="audit/peos-chain-consolidated-20261204")
    reject({"package.json": infra["README.md"]})
    reject({p: v for p, v in entries.items() if p != MANIFEST})
    reject({p: v for p, v in entries.items() if p != PREFIX + "0008_test.sql"})
    reject({**entries, PREFIX + "0009_extra.sql": infra["README.md"]})
    reject({**entries, MANIFEST: ("120000", "blob", key)})
    reject({**entries, PREFIX + "0001_test.sql": ("120000", "blob", "1".zfill(40))})
    reject(entries, blobs={**data, "1".zfill(40): b"changed"})
    old = {k: v for k, v in manifest.items() if k != "0008"}
    reject(entries, blobs={**data, key: json.dumps(old).encode()})
    reject(entries, blobs={**data, key: b'{"0001":{},"0001":{}}'})
    wrong = {**manifest, "0001": {**manifest["0001"], "file": "../test.sql"}}
    reject(entries, blobs={**data, key: json.dumps(wrong).encode()})
    wrong = {**manifest, "0001": {**manifest["0001"], "sha256": "0" * 64}}
    reject(entries, blobs={**data, key: json.dumps(wrong).encode()})
    reject(entries, blobs={**data, key: b'[]'})
    with tempfile.TemporaryDirectory() as tmp:
        root = pathlib.Path(tmp)
        subprocess.run(["git", "init", "-q"], cwd=tmp, check=True)
        subprocess.run(["git", "config", "user.name", "PEOS selftest"], cwd=tmp, check=True)
        subprocess.run(["git", "config", "user.email", "peos-selftest@example.invalid"], cwd=tmp, check=True)
        (root / "db" / "migrations").mkdir(parents=True)
        (root / "db" / "migrations.sha256.json").write_text("{}\\n")
        (root / "db" / "migrations" / "0001_test.sql").write_text("-- synthetic\\n")
        subprocess.run(["git", "add", "."], cwd=tmp, check=True)
        subprocess.run(["git", "commit", "-m", "nested tree selftest"], cwd=tmp, check=True, stdout=subprocess.DEVNULL)
        commit = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=tmp).decode().strip()
        nested = tree(commit, cwd=tmp)
        require("db/migrations.sha256.json" in nested and "db/migrations/0001_test.sql" in nested,
                "SELFTEST_TREE_RECURSIVE")
    print(json.dumps({"valid": 2, "rejected": rejected, "recursive_tree": "PASS"}))


def main():
    args = sys.argv[1:]
    if args == ["selftest"]:
        selftest()
        return
    require(len(args) == 5 and args[0] == "verify", "USAGE_REJECTED")
    _, commit, base, profile, branch = args
    require(profile in {"classify", "operational"}, "PROFILE_REJECTED")
    require(base == "-" or re.fullmatch(r"[0-9a-f]{40}", base), "BASE_REJECTED")
    if base != "-":
        require(git("merge-base", "--is-ancestor", base, commit) == b"", "BASE_NOT_ANCESTOR")
    print(verify(tree(commit), None if base == "-" else tree(base), trusted_hashes(), blob,
                 require_operational=profile == "operational", branch=branch))


if __name__ == "__main__":
    try:
        main()
    except Blocked as error:
        print("HOLD " + str(error), file=sys.stderr)
        sys.exit(1)
    except Exception:
        print("HOLD MANIFEST_VERIFICATION_ERROR", file=sys.stderr)
        sys.exit(1)
