#!/usr/bin/env python3
"""Build an isolated eight-migration PG19 fixture for testing the 0009 upgrade path.

Never use this fixture against Neon or any persistent database.
"""
import hashlib
import json
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parents[2]
CHAIN_SOURCE_SHA = "1d7af21ad116ff8e833f243cc9c0273abde832a2"


def require(ok, reason):
    if not ok:
        raise SystemExit(reason)


def main():
    manifest = json.loads((ROOT / "db/migrations.sha256.json").read_text())
    versions = [f"{index:04}" for index in range(1, 10)]
    require(list(manifest) == versions, "BAD_MANIFEST")
    parts = []
    for version in versions[:8]:
        entry = manifest[version]
        raw = (ROOT / entry["file"]).read_bytes()
        require(hashlib.sha256(raw).hexdigest() == entry["sha256"],
                "MIGRATION_HASH_MISMATCH_" + version)
        sql = raw.decode("utf-8")
        sql, n = re.subn(r"(?m)^BEGIN;[ \t]*$", "", sql, count=1)
        sql, m = re.subn(r"(?m)^COMMIT;[ \t]*$", "", sql, count=1)
        require((n, m) == (1, 1), "INVALID_TRANSACTION_WRAPPER_" + version)
        parts.append(sql + "\nRESET ROLE;\n")

    print("BEGIN; SELECT pg_advisory_xact_lock(20261130,7);")
    print("""DO $$ BEGIN
 IF current_setting('server_version_num')::int/10000<>19
 OR to_regnamespace('agency') IS NOT NULL
 OR EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN
   ('agenciador_owner','agenciador_migrator','agenciador_runtime',
    'agenciador_audit_reader','agenciador_migrator_login',
    'agenciador_runtime_login','agenciador_audit_login'))
 THEN RAISE EXCEPTION 'EIGHT_MIGRATION_FIXTURE_REQUIRES_EMPTY_PG19'; END IF;
 END $$;""")
    print("\n".join(parts))
    print("SET LOCAL ROLE agenciador_owner;")
    for version in versions[:8]:
        print("INSERT INTO agency.schema_migrations(version,sha256,source_commit) VALUES ('%s','%s','%s');"
              % (version, manifest[version]["sha256"], CHAIN_SOURCE_SHA))
    print("COMMIT;")


if __name__ == "__main__":
    main()
