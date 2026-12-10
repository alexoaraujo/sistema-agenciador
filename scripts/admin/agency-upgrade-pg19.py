#!/usr/bin/env python3
"""Emit an atomic, fail-closed upgrade from the pinned P2 eight-migration chain to 0009.

This emits SQL only. The caller must first attest the exact disposable Neon
branch in project steep-fog-20143280, endpoint, host, lease, and protected
Environment. Never use on Production or a permanent branch during validation.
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


def build_sql():
    manifest = json.loads((ROOT / "db/migrations.sha256.json").read_text())
    versions = [f"{index:04}" for index in range(1, 10)]
    require(list(manifest) == versions, "BAD_MANIFEST")
    expected_files = [entry["file"] for entry in manifest.values()]
    actual_files = [path.relative_to(ROOT).as_posix()
                    for path in sorted((ROOT / "db/migrations").glob("*.sql"))]
    require(actual_files == expected_files, "UNEXPECTED_MIGRATION_SET")

    for version, entry in manifest.items():
        raw = (ROOT / entry["file"]).read_bytes()
        require(hashlib.sha256(raw).hexdigest() == entry["sha256"],
                "MIGRATION_HASH_MISMATCH_" + version)

    expected_v8 = {version: manifest[version]["sha256"] for version in versions[:8]}
    expected_json = json.dumps(expected_v8, sort_keys=True)
    entry = manifest["0009"]
    migration = (ROOT / entry["file"]).read_text(encoding="utf-8")

    migration, n_begin = re.subn(r"(?m)^BEGIN;[ \t]*$", "", migration, count=1)
    migration, n_role = re.subn(r"(?m)^SET LOCAL ROLE agenciador_owner;[ \t]*$", "", migration, count=1)
    migration, n_commit = re.subn(r"(?m)^COMMIT;[ \t]*$", "", migration, count=1)
    require((n_begin, n_role, n_commit) == (1, 1, 1), "INVALID_MIGRATION_0009_WRAPPERS")

    preflight = f"""DO $preflight$
DECLARE
  migration_count bigint;
  source_count bigint;
  chain_source_value text;
  actual_hashes jsonb;
  version_check text;
  verifier_source text;
BEGIN
  IF current_database() <> 'agenciador' THEN
    RAISE EXCEPTION 'MIGRATION_0009_DATABASE_REJECTED';
  END IF;
  IF current_setting('server_version_num')::integer / 10000 <> 19 THEN
    RAISE EXCEPTION 'MIGRATION_0009_REQUIRES_POSTGRESQL_19';
  END IF;
  IF session_user <> 'agenciador_migrator_login'
     OR current_user <> 'agenciador_owner'
     OR NOT pg_has_role(session_user, 'agenciador_migrator', 'MEMBER')
     OR NOT pg_has_role(session_user, 'agenciador_owner', 'SET') THEN
    RAISE EXCEPTION 'MIGRATION_0009_MIGRATOR_IDENTITY_REJECTED';
  END IF;
  IF to_regclass('agency.schema_migrations') IS NULL THEN
    RAISE EXCEPTION 'MIGRATION_0009_HISTORY_MISSING';
  END IF;

  SELECT count(*), count(DISTINCT source_commit), min(source_commit),
         coalesce(jsonb_object_agg(version, sha256), '{{}}'::jsonb)
    INTO migration_count, source_count, chain_source_value, actual_hashes
    FROM agency.schema_migrations;

  IF migration_count <> 8 OR source_count <> 1
     OR chain_source_value <> '{CHAIN_SOURCE_SHA}' THEN
    RAISE EXCEPTION 'MIGRATION_0009_BASELINE_PROVENANCE_REJECTED';
  END IF;
  IF actual_hashes <> '{expected_json}'::jsonb THEN
    RAISE EXCEPTION 'MIGRATION_0009_BASELINE_HASHES_REJECTED';
  END IF;

  SELECT pg_get_constraintdef(oid) INTO version_check
    FROM pg_constraint
   WHERE conrelid = 'agency.schema_migrations'::regclass
     AND conname = 'schema_migrations_version_check';
  IF position('000[1-8]' IN coalesce(version_check, '')) = 0 THEN
    RAISE EXCEPTION 'MIGRATION_0009_BASELINE_VERSION_CONSTRAINT_REJECTED';
  END IF;

  SELECT prosrc INTO verifier_source
    FROM pg_proc
   WHERE oid = to_regprocedure('agency.migration_history_matches(jsonb)');
  IF position('count(*)=8' IN coalesce(verifier_source, '')) = 0 THEN
    RAISE EXCEPTION 'MIGRATION_0009_BASELINE_VERIFIER_REJECTED';
  END IF;
END
$preflight$;"""

    return (
        "BEGIN;\n"
        "SELECT pg_advisory_xact_lock(20261130,7);\n"
        "SET LOCAL ROLE agenciador_owner;\n"
        + preflight + "\n"
        + "SET LOCAL agency.migration_source_commit = '" + CHAIN_SOURCE_SHA + "';\n"
        + "SET LOCAL agency.migration_0009_sha256 = '" + entry["sha256"] + "';\n"
        + migration.strip() + "\n"
        + "COMMIT;\n"
    )


def main():
    sql = build_sql()
    if len(sys.argv) > 1 and sys.argv[1] == "selftest":
        for marker in (
            "MIGRATION_0009_DATABASE_REJECTED",
            "MIGRATION_0009_BASELINE_PROVENANCE_REJECTED",
            "MIGRATION_0009_BASELINE_HASHES_REJECTED",
            "agenciador_migrator_login",
            "agency.migration_source_commit",
            "agency.migration_0009_sha256",
            "INSERT INTO agency.schema_migrations",
            "COMMIT;",
        ):
            require(marker in sql, "SELFTEST_UPGRADE_PLAN_" + marker.replace(".", "_"))
        require(sql.count("BEGIN;") == 1 and sql.count("COMMIT;") == 1,
                "SELFTEST_UPGRADE_ATOMICITY")
        print("PASS_PG19_EXISTING_EIGHT_TO_NINE_UPGRADE_PLAN")
        return
    sys.stdout.write(sql)


if __name__ == "__main__":
    main()
