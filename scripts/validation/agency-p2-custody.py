#!/usr/bin/env python3
"""Protected P2-only encrypted B2 backup, independent readback, and remote PG19 restore."""
import base64
import datetime as dt
import hashlib
import json
import os
import pathlib
import re
import shutil
import ssl
import subprocess
import sys
import tarfile
import tempfile
import urllib.error
import urllib.parse
import urllib.request
import uuid

from agency_p2_custody_binding import Binding, validate_pair

PROJECT = "shiny-waterfall-35503890"
PRODUCTION = "br-muddy-sound-b6kuslay"
BUCKET = "sistema-agenciador-backups"
BUCKET_ID = "559262fbf4512aaeaa280611"
ENDPOINT = "https://s3.us-east-005.backblazeb2.com"
MIGRATION_SOURCE_SHA = "1d7af21ad116ff8e833f243cc9c0273abde832a2"
TABLES = ("audit_events", "commission_receipts", "commission_reversals", "companies",
          "drivers", "freights", "loads", "owner_identity", "schema_migrations", "vehicles")
EXPECTED_MIGRATIONS = {
    "0001": "1667fd31ba9bbb1a556c52a7892e99f25cd7f9503df9566471dcfc385bc1ef25",
    "0002": "a1be30ccda5361cdf133d500272c7458490a224a495152ea0ca7b7378d04d6c9",
    "0003": "6b727f05e00b1ab5334016ef4ceb43a64686f1b04482ca6143f1e599c2a58d43",
    "0004": "677a9436cd6d83568d822d52004e24582d2a98b2e3209f7309039aff66b9a8b0",
    "0005": "4e788b862cc4b0ad8f5a9a5c319403df9983c6139bf78aad324072fd951624b2",
    "0006": "6cfc6c020c424744437c575ed26e23f43042c2d4d1f84ed05288d33cd8451563",
    "0007": "467abce310102540782b84a72a2d78f3c2566da31def033126b61af28abb9766",
    "0008": "523d9f20a2c8920dceab6962732f883e4bc3e4f4d9da99f3e009c8f123f64e27",
    "0009": "f9d7fe8b485c9f993a6553bfd1eb70d63d177f6766e6659e90f3931a977bb682",
}
PRESERVED_MIGRATION_SOURCE_SHA = "8a7947fc7b40fe62a3191d4c67e1306a8061f7ae"
PRESERVED_EXPECTED_MIGRATIONS = {
    "0001": "1667fd31ba9bbb1a556c52a7892e99f25cd7f9503df9566471dcfc385bc1ef25",
    "0002": "a1be30ccda5361cdf133d500272c7458490a224a495152ea0ca7b7378d04d6c9",
    "0003": "6b727f05e00b1ab5334016ef4ceb43a64686f1b04482ca6143f1e599c2a58d43",
    "0004": "677a9436cd6d83568d822d52004e24582d2a98b2e3209f7309039aff66b9a8b0",
    "0005": "4e788b862cc4b0ad8f5a9a5c319403df9983c6139bf78aad324072fd951624b2",
    "0006": "6cfc6c020c424744437c575ed26e23f43042c2d4d1f84ed05288d33cd8451563",
    "0007": "467abce310102540782b84a72a2d78f3c2566da31def033126b61af28abb9766",
}

PRESERVED_BACKUP_KEY = "sistema-agenciador/backups/p2/141f8c7f2985d7a9993c5d9919c4f7f4943441c5/46792755529-16/agency.tar.age"
PRESERVED_BACKUP_VERSION = "4_z559262fbf4512aaeaa280611_f10096d853969fca9_d20261202_m044543_c005_v0501054_t0025_u01796186743422"
PRESERVED_BACKUP_FINGERPRINT = "2e986628efd55e341c1d62015438ca75b3483cb4fb36838e55e79d8f5e4c9a93"
PRESERVED_WRITER_ID_SHA256 = "3d982b15651a841533c8e5de3f106ef6f05b536c27f54b92d4066a64b37c1a4d"
PRESERVED_MANIFEST = {
    "executor_sha": "141f8c7f2985d7a9993c5d9919c4f7f4943441c5",
    "migration_source_sha": PRESERVED_MIGRATION_SOURCE_SHA,
    "source_expires": "2026-12-03T00:00:00Z",
    "source_branch": "br-polished-tooth-b6ke4bjm",
    "source_endpoint": "ep-bold-pond-b6r2oaid",
    "source_host": "ep-bold-pond-b6r2oaid.c-2.sa-east-1.aws.neon.tech",
    "restore_branch": "br-quiet-dust-b6udb4oq",
    "restore_endpoint": "ep-frosty-star-b601os19",
    "restore_host": "ep-frosty-star-b601os19.c-2.sa-east-1.aws.neon.tech",
    "restore_expires": "2026-12-03T00:00:00Z",
}

def require(ok, reason):
    if not ok:
        raise ValueError(reason)

def env(key):
    value = os.environ.get(key, "")
    require(bool(value), "MISSING_" + key)
    return value

def sha(path):
    with open(path, "rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()

def sanitized_diagnostics(stderr, child_env=None):
    """Emit bounded PostgreSQL diagnostics without connection or row secrets."""
    text = stderr.decode("utf-8", errors="replace") if isinstance(stderr, bytes) else str(stderr or "")
    secrets = []
    for key, value in (child_env or {}).items():
        if value and re.search(r"(PASSWORD|SECRET|TOKEN|PRIVATE|KEY|DATABASE_URL|IDENTITY)", key):
            secrets.append(value)
    for secret in sorted(secrets, key=len, reverse=True):
        text = text.replace(secret, "[REDACTED]")
    text = re.sub(r"(?i)(postgres(?:ql)?://[^:\s/@]+:)[^@\s]+(@)", r"\1[REDACTED]\2", text)
    text = re.sub(r"(?i)(password\s*[=:]\s*)[^\s,;]+", r"\1[REDACTED]", text)
    text = re.sub(r"(?im)^\s*(DETAIL|CONTEXT):.*$", r"\1: [REDACTED]", text)
    text = re.sub(r"AGE-SECRET-KEY-1[A-Z0-9]+", "[REDACTED_AGE_IDENTITY]", text)
    text = re.sub(r"(?i)\b(?:AKIA|AGE-SECRET-KEY-)[A-Z0-9]+\b", "[REDACTED_KEY]", text)
    # Preserve SQL structure and identifiers, but suppress literal row values.
    text = re.sub(r"'(?:''|[^'])*'", "'[REDACTED_LITERAL]'", text)
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    selected = []
    for line in lines:
        if re.search(r"(?i)(pg_restore: error:|error:|SQLSTATE|DETAIL:|HINT:|CONTEXT:|Command was:)", line):
            selected.append(line[:500])
        if len(selected) >= 8:
            break
    return selected

def call(args, *, data=None, output=None, child_env=None, timeout=300):
    result = subprocess.run(args, input=data, stdout=output or subprocess.PIPE,
                            stderr=subprocess.PIPE, env=child_env, timeout=timeout)
    if result.returncode != 0:
        for line in sanitized_diagnostics(result.stderr, child_env):
            print("SAFE_DIAGNOSTIC " + line, file=sys.stderr)
    require(result.returncode == 0, "COMMAND_FAILED")
    return result.stdout

def pg_env(url, host, database, user):
    parsed = urllib.parse.urlsplit(url)
    query = urllib.parse.parse_qs(parsed.query, strict_parsing=True, keep_blank_values=True)
    password = urllib.parse.unquote(parsed.password or "")
    require(parsed.scheme in ("postgres", "postgresql")
            and parsed.hostname == host and parsed.port in (None, 5432)
            and parsed.path == "/" + database
            and urllib.parse.unquote(parsed.username or "") == user
            and bool(password) and not any(c in password for c in ("\r", "\n", "\x00"))
            and not parsed.fragment
            and query == {"sslmode": ["verify-full"], "channel_binding": ["require"]},
            "DATABASE_BINDING_REJECTED")
    return {
        "PGHOST": host, "PGPORT": "5432", "PGDATABASE": database, "PGUSER": user,
        "PGPASSWORD": password, "PGSSLMODE": "verify-full", "PGSSLROOTCERT": "system",
        "PGCHANNELBINDING": "require", "PGGSSENCMODE": "disable",
        "PGSSLMINPROTOCOLVERSION": "TLSv1.2", "PGCONNECT_TIMEOUT": "15",
    }

def pg_command(config, command):
    return (["docker", "run", "--pull=never", "--rm", "-i",
             *sum((["-e", key] for key in config), []), env("AGENCY_PG_IMAGE_ID"), *command],
            {**os.environ, **config})

def psql(config, sql):
    args, child = pg_command(config, ["psql", "-XqAt", "-v", "ON_ERROR_STOP=1"])
    return call(args, data=sql.encode(), child_env=child).decode().strip()

def baseline_sql():
    rows = [
        "SELECT '%s' AS name,count(*) AS n,encode(sha256(convert_to(coalesce("
        "string_agg(to_jsonb(t)::text,E'\\n' ORDER BY to_jsonb(t)::text COLLATE \"C\"),''),"
        "'UTF8')),'hex') AS digest FROM agency.%s t" % (table, table)
        for table in TABLES
    ]
    return "SELECT jsonb_object_agg(name,jsonb_build_array(n,digest)) FROM (" + " UNION ALL ".join(rows) + ") q;"

def fingerprint_differences(expected, actual):
    differences = []
    for table in sorted(set(expected) | set(actual)):
        before, after = expected.get(table), actual.get(table)
        if before != after:
            before = before if isinstance(before, list) and len(before) == 2 else [None, None]
            after = after if isinstance(after, list) and len(after) == 2 else [None, None]
            differences.append(
                "table=" + table
                + " expected_rows=" + str(before[0]) + " actual_rows=" + str(after[0])
                + " expected_sha256=" + str(before[1]) + " actual_sha256=" + str(after[1]))
    return differences

def compare_fingerprints(expected, actual):
    differences = fingerprint_differences(expected, actual)
    for difference in differences:
        print("SAFE_FINGERPRINT_MISMATCH " + difference, file=sys.stderr)
    return not differences

def restore_fingerprint_sql():
    # Match the source manifest's RLS principal. agenciador_owner intentionally
    # has no SELECT policy on agency.audit_events.
    return "SET ROLE agenciador_backup_login; " + baseline_sql()

def history_guard(migration_sha, expected_migrations=None):
    expected_migrations = EXPECTED_MIGRATIONS if expected_migrations is None else expected_migrations
    expected = json.dumps(expected_migrations, sort_keys=True)
    return ("(SELECT count(*)=%d AND count(DISTINCT source_commit)=1 "
            "AND bool_and(source_commit='%s') "
            "AND coalesce(jsonb_object_agg(version,sha256),'{}'::jsonb)='%s'::jsonb "
            "FROM agency.schema_migrations)" %
            (len(expected_migrations), migration_sha, expected))

def commission_ceiling_guard():
    # Migration 0008 adds the commission ceiling; migration 0009 strengthens the
    # nine-version provenance verifier without changing the historical freight routines.
    return """(
      EXISTS(SELECT 1 FROM pg_constraint
        WHERE conrelid='agency.freights'::regclass
          AND conname='freights_commission_ceiling' AND contype='c' AND convalidated
          AND pg_get_constraintdef(oid) LIKE '%commission_cents <= freight_cents%')
      AND (SELECT count(*)=2 AND coalesce(bool_and(
        p.prosecdef AND p.provolatile='v'
        AND pg_get_userbyid(p.proowner)='agenciador_owner'
        AND p.proconfig=ARRAY['search_path=pg_catalog, pg_temp']
        AND p.prosrc LIKE '%p_commission_cents>p_freight_cents%'
        AND has_function_privilege('agenciador_runtime',p.oid,'EXECUTE')
        AND NOT has_function_privilege('agenciador_audit_reader',p.oid,'EXECUTE')),false)
        FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
        WHERE n.nspname='agency' AND (
          (p.proname='create_freight' AND p.proargnames=ARRAY[
            'p_load_id','p_driver_id','p_vehicle_id','p_freight_cents','p_commission_cents','p_commission_payer']::text[]
            AND p.prorettype='uuid'::regtype)
          OR
          (p.proname='update_freight' AND p.proargnames=ARRAY[
            'p_id','p_driver_id','p_vehicle_id','p_freight_cents','p_commission_cents','p_commission_payer']::text[]
            AND p.prorettype='void'::regtype)))
      AND (SELECT count(*)=1 AND coalesce(bool_and(
        p.prosecdef AND p.provolatile='s'
        AND pg_get_userbyid(p.proowner)='agenciador_owner'
        AND p.proconfig=ARRAY['search_path=pg_catalog, pg_temp']
        AND p.prosrc LIKE '%count(*) = 9%'
        AND p.prosrc LIKE '%count(DISTINCT source_commit) = 1%'
        AND has_function_privilege('agenciador_runtime',p.oid,'EXECUTE')
        AND NOT has_function_privilege('agenciador_audit_reader',p.oid,'EXECUTE')),false)
        FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
        WHERE n.nspname='agency' AND p.proname='migration_history_matches'
          AND pg_get_function_identity_arguments(p.oid)='p_expected jsonb'
          AND p.prorettype='boolean'::regtype)
    )"""


def source_guard(migration_sha):
    names = "ARRAY['audit_events','commission_receipts','commission_reversals','companies','drivers','freights','loads','owner_identity','schema_migrations','vehicles']::text[]"
    return """SELECT current_setting('server_version_num')::int/10000=19
      AND current_user='agenciador_backup_login'
      AND (SELECT count(*)=10 AND array_agg(c.relname::text ORDER BY c.relname)=%s
        AND coalesce(bool_and(c.relrowsecurity AND c.relforcerowsecurity
          AND pg_get_userbyid(c.relowner)='agenciador_owner'
          AND has_table_privilege(current_user,c.oid,'SELECT')
          AND NOT has_table_privilege(current_user,c.oid,'INSERT,UPDATE,DELETE,TRUNCATE')),false)
        FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname='agency' AND c.relkind='r')
      AND (SELECT count(*)=10 AND coalesce(bool_and(
        roles=ARRAY[current_user::name] AND cmd='SELECT' AND qual='true' AND permissive='PERMISSIVE'),false)
        FROM pg_policies WHERE schemaname='agency' AND policyname='backup_snapshot_read')
      AND NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='agency' AND permissive='RESTRICTIVE')
      AND (SELECT count(*)=41 AND coalesce(bool_and(permissive='PERMISSIVE'),false)
        FROM pg_policies WHERE schemaname='agency')
      AND has_schema_privilege(current_user,'agency','USAGE')
      AND (SELECT pg_get_userbyid(nspowner)='agenciador_owner'
        FROM pg_namespace WHERE nspname='agency')
      AND (SELECT rolcanlogin FROM pg_roles WHERE rolname=current_user)
      AND (SELECT count(*)=1 AND coalesce(bool_and(pg_get_userbyid(c.relowner)='agenciador_owner'
        AND has_sequence_privilege(current_user,c.oid,'SELECT')
        AND NOT has_sequence_privilege(current_user,c.oid,'USAGE')
        AND NOT has_sequence_privilege(current_user,c.oid,'UPDATE')),false)
        FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname='agency' AND c.relkind='S')
      AND EXISTS(SELECT 1 FROM agency.companies WHERE name='PEOS P2 SYNTHETIC')
      AND (SELECT coalesce(sum(signed_cents),0)=0 FROM agency.commission_ledger)
      AND NOT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname='agency' AND c.relkind='S'
          AND (NOT has_sequence_privilege(current_user,c.oid,'SELECT')
            OR has_sequence_privilege(current_user,c.oid,'USAGE')
            OR has_sequence_privilege(current_user,c.oid,'UPDATE')))
      AND NOT (SELECT rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication OR rolinherit
        FROM pg_roles WHERE rolname=current_user)
      AND (SELECT NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole AND NOT rolcreatedb
        AND NOT rolreplication AND NOT rolinherit AND NOT rolcanlogin
        FROM pg_roles WHERE rolname='agenciador_owner')
      AND NOT pg_has_role(current_user,'agenciador_owner','MEMBER')
      AND NOT pg_has_role(current_user,'agenciador_migrator','MEMBER')
      AND NOT pg_has_role(current_user,'agenciador_runtime','MEMBER')
      AND NOT pg_has_role(current_user,'agenciador_audit_reader','MEMBER')
      AND NOT pg_has_role(current_user,'neon_superuser','MEMBER')
      AND %s AND %s;""" % (names, history_guard(migration_sha), commission_ceiling_guard())

def restore_login_roles_guard():
    """Require the three non-privileged login roles and their SET-only group bindings."""
    return """(SELECT count(*)=3 AND coalesce(bool_and(rolcanlogin AND NOT rolsuper
        AND NOT rolbypassrls AND NOT rolcreaterole AND NOT rolcreatedb
        AND NOT rolreplication AND NOT rolinherit),false)
        FROM pg_roles WHERE rolname IN
        ('agenciador_runtime_login','agenciador_migrator_login','agenciador_audit_login'))
      AND (SELECT count(*)=4 AND coalesce(bool_and(NOT rolcanlogin AND NOT rolsuper
        AND NOT rolbypassrls AND NOT rolcreaterole AND NOT rolcreatedb
        AND NOT rolreplication AND NOT rolinherit),false)
        FROM pg_roles WHERE rolname IN
        ('agenciador_owner','agenciador_migrator','agenciador_runtime','agenciador_audit_reader'))
      AND (SELECT rolcanlogin AND NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole
        AND NOT rolcreatedb AND NOT rolreplication AND NOT rolinherit
        FROM pg_roles WHERE rolname='agenciador_restore_login')
      AND (SELECT rolcanlogin AND NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole
        AND NOT rolcreatedb AND NOT rolreplication AND NOT rolinherit
        FROM pg_roles WHERE rolname='agenciador_backup_login')
      AND NOT EXISTS(SELECT 1 FROM pg_auth_members m
        JOIN pg_roles member ON member.oid=m.member
        WHERE member.rolname='agenciador_backup_login')
      AND (SELECT count(*)=2 AND coalesce(bool_and(NOT m.admin_option
        AND NOT m.inherit_option AND m.set_option
        AND parent.rolname IN ('agenciador_owner','agenciador_backup_login')),false)
        FROM pg_auth_members m
        JOIN pg_roles member ON member.oid=m.member
        JOIN pg_roles parent ON parent.oid=m.roleid
        WHERE member.rolname='agenciador_restore_login')
      AND (SELECT count(*)=4 AND coalesce(bool_and(NOT m.admin_option
        AND NOT m.inherit_option AND m.set_option
        AND ((member.rolname='agenciador_runtime_login' AND parent.rolname='agenciador_runtime')
          OR (member.rolname='agenciador_migrator_login' AND parent.rolname='agenciador_migrator')
          OR (member.rolname='agenciador_audit_login' AND parent.rolname='agenciador_audit_reader')
          OR (member.rolname='agenciador_migrator' AND parent.rolname='agenciador_owner'))),false)
        FROM pg_auth_members m
        JOIN pg_roles member ON member.oid=m.member
        JOIN pg_roles parent ON parent.oid=m.roleid
        WHERE member.rolname IN
        ('agenciador_runtime_login','agenciador_migrator_login','agenciador_audit_login','agenciador_migrator'))
      AND (SELECT pg_has_role(m.oid,g.oid,'SET') FROM pg_roles m
        JOIN pg_roles g ON g.rolname='agenciador_runtime'
        WHERE m.rolname='agenciador_runtime_login') IS TRUE
      AND (SELECT pg_has_role(m.oid,g.oid,'SET') FROM pg_roles m
        JOIN pg_roles g ON g.rolname='agenciador_migrator'
        WHERE m.rolname='agenciador_migrator_login') IS TRUE
      AND (SELECT pg_has_role(m.oid,g.oid,'SET') FROM pg_roles m
        JOIN pg_roles g ON g.rolname='agenciador_owner'
        WHERE m.rolname='agenciador_migrator') IS TRUE
      AND (SELECT NOT pg_has_role(m.oid,g.oid,'MEMBER') FROM pg_roles m
        JOIN pg_roles g ON g.rolname='agenciador_runtime'
        WHERE m.rolname='agenciador_migrator') IS TRUE
      AND (SELECT NOT pg_has_role(m.oid,g.oid,'MEMBER') FROM pg_roles m
        JOIN pg_roles g ON g.rolname='agenciador_audit_reader'
        WHERE m.rolname='agenciador_migrator') IS TRUE
      AND (SELECT NOT pg_has_role(m.oid,g.oid,'MEMBER') FROM pg_roles m
        JOIN pg_roles g ON g.rolname='neon_superuser'
        WHERE m.rolname='agenciador_migrator') IS TRUE
      AND (SELECT pg_has_role(m.oid,g.oid,'SET') FROM pg_roles m
        JOIN pg_roles g ON g.rolname='agenciador_audit_reader'
        WHERE m.rolname='agenciador_audit_login') IS TRUE
      AND (SELECT NOT pg_has_role(m.oid,g.oid,'MEMBER') FROM pg_roles m
        JOIN pg_roles g ON g.rolname='agenciador_owner'
        WHERE m.rolname='agenciador_runtime_login') IS TRUE
      AND (SELECT NOT pg_has_role(m.oid,g.oid,'MEMBER') FROM pg_roles m
        JOIN pg_roles g ON g.rolname='agenciador_migrator'
        WHERE m.rolname='agenciador_runtime_login') IS TRUE
      AND (SELECT NOT pg_has_role(m.oid,g.oid,'MEMBER') FROM pg_roles m
        JOIN pg_roles g ON g.rolname='agenciador_audit_reader'
        WHERE m.rolname='agenciador_runtime_login') IS TRUE
      AND (SELECT NOT pg_has_role(m.oid,g.oid,'MEMBER') FROM pg_roles m
        JOIN pg_roles g ON g.rolname='neon_superuser'
        WHERE m.rolname='agenciador_runtime_login') IS TRUE
      AND (SELECT NOT pg_has_role(m.oid,g.oid,'MEMBER') FROM pg_roles m
        JOIN pg_roles g ON g.rolname='agenciador_runtime'
        WHERE m.rolname='agenciador_migrator_login') IS TRUE
      AND (SELECT NOT pg_has_role(m.oid,g.oid,'MEMBER') FROM pg_roles m
        JOIN pg_roles g ON g.rolname='agenciador_audit_reader'
        WHERE m.rolname='agenciador_migrator_login') IS TRUE
      AND (SELECT NOT pg_has_role(m.oid,g.oid,'MEMBER') FROM pg_roles m
        JOIN pg_roles g ON g.rolname='neon_superuser'
        WHERE m.rolname='agenciador_migrator_login') IS TRUE
      AND (SELECT NOT pg_has_role(m.oid,g.oid,'MEMBER') FROM pg_roles m
        JOIN pg_roles g ON g.rolname='agenciador_owner'
        WHERE m.rolname='agenciador_audit_login') IS TRUE
      AND (SELECT NOT pg_has_role(m.oid,g.oid,'MEMBER') FROM pg_roles m
        JOIN pg_roles g ON g.rolname='agenciador_runtime'
        WHERE m.rolname='agenciador_audit_login') IS TRUE
      AND (SELECT NOT pg_has_role(m.oid,g.oid,'MEMBER') FROM pg_roles m
        JOIN pg_roles g ON g.rolname='agenciador_migrator'
        WHERE m.rolname='agenciador_audit_login') IS TRUE
      AND (SELECT NOT pg_has_role(m.oid,g.oid,'MEMBER') FROM pg_roles m
        JOIN pg_roles g ON g.rolname='neon_superuser'
        WHERE m.rolname='agenciador_audit_login') IS TRUE"""


def restore_guard(migration_sha, expected_migrations=None, include_commission_ceiling=True):
    commission_guard = commission_ceiling_guard() if include_commission_ceiling else "TRUE"
    return """SELECT current_setting('server_version_num')::int/10000=19
      AND current_database()='agenciador_restore_db'
      AND (SELECT pg_get_userbyid(nspowner)='agenciador_owner'
        FROM pg_namespace WHERE nspname='agency')
      AND session_user='agenciador_restore_login' AND current_user='agenciador_owner'
      AND pg_has_role(session_user,'agenciador_owner','SET')
      AND pg_has_role(session_user,'agenciador_backup_login','SET')
      AND (SELECT NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole AND NOT rolcreatedb
        AND NOT rolreplication AND NOT rolinherit AND rolcanlogin
        FROM pg_roles WHERE rolname='agenciador_backup_login')
      AND (SELECT count(*)=10 AND coalesce(bool_and(
        has_table_privilege('agenciador_backup_login',c.oid,'SELECT')
        AND NOT has_table_privilege('agenciador_backup_login',c.oid,'INSERT,UPDATE,DELETE,TRUNCATE')),false)
        FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname='agency' AND c.relkind='r')
      AND (SELECT count(*)=1 AND coalesce(bool_and(
        has_sequence_privilege('agenciador_backup_login',c.oid,'SELECT')
        AND NOT has_sequence_privilege('agenciador_backup_login',c.oid,'USAGE')
        AND NOT has_sequence_privilege('agenciador_backup_login',c.oid,'UPDATE')),false)
        FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname='agency' AND c.relkind='S')
      AND (SELECT NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole AND NOT rolcreatedb
        AND NOT rolreplication AND NOT rolinherit AND rolcanlogin
        FROM pg_roles WHERE rolname='agenciador_restore_login')
      AND (SELECT count(*)=4 AND coalesce(bool_and(NOT rolsuper AND NOT rolbypassrls
        AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolreplication AND NOT rolinherit
        AND NOT rolcanlogin),false)
        FROM pg_roles WHERE rolname IN ('agenciador_owner','agenciador_migrator','agenciador_runtime','agenciador_audit_reader'))
      AND NOT pg_has_role(session_user,'agenciador_migrator','MEMBER')
      AND NOT pg_has_role(session_user,'agenciador_runtime','MEMBER')
      AND NOT pg_has_role(session_user,'agenciador_audit_reader','MEMBER')
      AND NOT pg_has_role(session_user,'neon_superuser','MEMBER')
      AND (SELECT count(*)=10 FROM pg_policies WHERE schemaname='agency' AND policyname='backup_snapshot_read'
        AND roles=ARRAY['agenciador_backup_login']::name[] AND cmd='SELECT' AND qual='true')
      AND (SELECT count(*)=41 AND coalesce(bool_and(permissive='PERMISSIVE'),false)
        FROM pg_policies WHERE schemaname='agency')
      AND NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='agency' AND permissive='RESTRICTIVE')
      AND has_table_privilege('agenciador_audit_reader','agency.audit_events','SELECT')
      AND has_table_privilege('agenciador_audit_reader','agency.schema_migrations','SELECT')
      AND NOT has_table_privilege('agenciador_runtime','agency.audit_events','SELECT')
      AND NOT has_table_privilege('agenciador_runtime','agency.commission_receipts','SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
      AND NOT has_table_privilege('agenciador_runtime','agency.commission_reversals','SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
      AND NOT has_table_privilege('agenciador_runtime','agency.commission_ledger','SELECT')
      AND (SELECT count(*)=10 AND coalesce(bool_and(c.relrowsecurity AND c.relforcerowsecurity
        AND pg_get_userbyid(c.relowner)='agenciador_owner'
        AND NOT has_table_privilege('agenciador_runtime',c.oid,'INSERT,UPDATE,DELETE,TRUNCATE')),false)
        FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname='agency' AND c.relkind='r')
      AND (SELECT count(*)=10 AND array_agg(c.relname::text ORDER BY c.relname)=ARRAY[
        'audit_events','commission_receipts','commission_reversals','companies','drivers',
        'freights','loads','owner_identity','schema_migrations','vehicles']::text[]
        FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname='agency' AND c.relkind='r')
      AND (SELECT count(*)=1 AND coalesce(bool_and(pg_get_userbyid(c.relowner)='agenciador_owner'
        AND has_sequence_privilege('agenciador_backup_login',c.oid,'SELECT')
        AND NOT has_sequence_privilege('agenciador_backup_login',c.oid,'USAGE')
        AND NOT has_sequence_privilege('agenciador_backup_login',c.oid,'UPDATE')),false)
        FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname='agency' AND c.relkind='S')
      AND EXISTS(SELECT 1 FROM agency.companies WHERE name='PEOS P2 SYNTHETIC')
      AND (SELECT coalesce(sum(signed_cents),0)=0 FROM agency.commission_ledger)
      AND (SELECT count(*)=5 AND coalesce(bool_and(roles=ARRAY['agenciador_runtime']::name[]
        AND cmd='SELECT' AND qual='agency.is_owner()'),false)
        FROM pg_policies WHERE schemaname='agency' AND tablename IN
        ('companies','drivers','vehicles','loads','freights') AND policyname='runtime_read')
      AND (SELECT count(*)=2 AND coalesce(bool_and(cmd='SELECT' AND qual='true'),false)
        FROM pg_policies WHERE schemaname='agency'
          AND ((tablename='audit_events' AND policyname='audit_read' AND roles=ARRAY['agenciador_audit_reader']::name[])
            OR (tablename='schema_migrations' AND policyname='migration_audit_read' AND roles=ARRAY['agenciador_audit_reader']::name[])))
      AND (SELECT count(*)=2 FROM pg_trigger WHERE NOT tgisinternal AND tgenabled='O'
        AND ((tgrelid='agency.commission_receipts'::regclass AND tgname='receipts_append_only')
          OR (tgrelid='agency.commission_reversals'::regclass AND tgname='reversals_append_only')))
      AND (SELECT count(*)=1 AND coalesce(bool_and(p.prosecdef AND p.provolatile='s'
        AND pg_get_userbyid(p.proowner)='agenciador_owner'
        AND p.proconfig=ARRAY['search_path=pg_catalog, pg_temp']
        AND has_function_privilege('agenciador_runtime',p.oid,'EXECUTE')
        AND NOT has_function_privilege('agenciador_audit_reader',p.oid,'EXECUTE')),false)
        FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
        WHERE n.nspname='agency' AND p.proname='is_owner' AND p.pronargs=0)
      AND (SELECT count(*)=3 FROM pg_trigger WHERE NOT tgisinternal AND tgenabled IN ('O','A')
        AND ((tgrelid='agency.freights'::regclass AND tgname='delivery_evidence_immutable')
          OR (tgrelid='agency.schema_migrations'::regclass AND tgname='schema_migrations_append_only')
          OR (tgrelid='agency.audit_events'::regclass AND tgname='audit_events_append_only')))
      AND EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='agency.freights'::regclass
        AND conname='freight_delivery_evidence' AND convalidated)
      AND NOT EXISTS(SELECT 1 FROM agency.freights WHERE status IN ('delivered','closed')
        AND (delivery_attested_at IS NULL OR delivery_attested_by IS NULL OR delivery_reference IS NULL
          OR delivery_sha256 IS NULL OR delivery_sha256 !~ '^[0-9a-f]{64}$'))
      AND has_function_privilege('agenciador_runtime','agency.confirm_delivery(uuid,text,text)','EXECUTE')
      AND has_function_privilege('agenciador_runtime','agency.migration_history_matches(jsonb)','EXECUTE')
      AND NOT has_table_privilege('agenciador_runtime','agency.schema_migrations','SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
      AND NOT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname='agency' AND c.relkind='r'
          AND has_table_privilege('agenciador_runtime',c.oid,'INSERT,UPDATE,DELETE,TRUNCATE'))
      AND (SELECT count(*)=2 AND coalesce(bool_and(NOT rolsuper AND NOT rolbypassrls
        AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolreplication AND NOT rolinherit
        AND rolcanlogin=(rolname='agenciador_runtime_login')),false)
        FROM pg_roles WHERE rolname IN ('agenciador_runtime','agenciador_runtime_login'))
      AND NOT pg_has_role('agenciador_runtime_login','agenciador_owner','MEMBER')
      AND NOT pg_has_role('agenciador_runtime_login','agenciador_migrator','MEMBER')
      AND NOT pg_has_role('agenciador_runtime_login','agenciador_audit_reader','MEMBER')
      AND NOT pg_has_role('agenciador_runtime_login','neon_superuser','MEMBER')
      AND pg_has_role('agenciador_runtime_login','agenciador_runtime','SET')
      AND %s AND %s AND %s;""" % (history_guard(migration_sha, expected_migrations), commission_guard, restore_login_roles_guard())

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None

def read_neon(path, token):
    request = urllib.request.Request(
        "https://console.neon.tech/api/v2/projects/" + PROJECT + path,
        headers={"Authorization": "Bearer " + token, "Accept": "application/json"},
    )
    opener = urllib.request.build_opener(
        urllib.request.ProxyHandler({}), NoRedirect(),
        urllib.request.HTTPSHandler(context=ssl.create_default_context()))
    try:
        with opener.open(request, timeout=15) as response:
            return json.loads(response.read(1024 * 1024))
    except urllib.error.HTTPError as error:
        raise ValueError("NEON_HTTP_" + str(error.code)) from None
    except Exception:
        raise ValueError("NEON_METADATA_READ_FAILED") from None

def verify_bindings():
    source = Binding(env("AGENCY_P2_CUSTODY_SOURCE_BRANCH_ID"),
                     env("AGENCY_P2_CUSTODY_SOURCE_ENDPOINT_ID"),
                     env("AGENCY_P2_CUSTODY_SOURCE_DB_HOST"),
                     env("AGENCY_P2_CUSTODY_SOURCE_LEASE_EXPIRES_AT"))
    restore = Binding(env("AGENCY_P2_CUSTODY_RESTORE_BRANCH_ID"),
                       env("AGENCY_P2_CUSTODY_RESTORE_ENDPOINT_ID"),
                       env("AGENCY_P2_CUSTODY_RESTORE_DB_HOST"),
                       env("AGENCY_P2_CUSTODY_RESTORE_LEASE_EXPIRES_AT"))
    runtime_branch = env("AGENCY_P2_RUNTIME_BRANCH_ID")
    runtime_endpoint = env("AGENCY_P2_RUNTIME_ENDPOINT_ID")
    migration_sha = env("AGENCY_P2_CUSTODY_MIGRATION_SOURCE_SHA")
    token = env("AGENCY_P2_NEON_METADATA_TOKEN")
    source_branch = read_neon("/branches/" + source.branch, token).get("branch", {})
    source_endpoint = read_neon("/endpoints/" + source.endpoint, token).get("endpoint", {})
    restore_branch = read_neon("/branches/" + restore.branch, token).get("branch", {})
    restore_endpoint = read_neon("/endpoints/" + restore.endpoint, token).get("endpoint", {})
    validate_pair(source, restore, runtime_branch, runtime_endpoint, env("GITHUB_SHA"),
                  env("APPROVED_SHA"), migration_sha,
                  (source_branch, source_endpoint), (restore_branch, restore_endpoint),
                  dt.datetime.now(dt.timezone.utc))
    require(migration_sha == MIGRATION_SOURCE_SHA,
            "MIGRATION_SOURCE_NOT_APPROVED")
    return {
        "source_branch": source.branch, "source_endpoint": source.endpoint, "source_host": source.host,
        "source_expires": source.expires, "restore_branch": restore.branch,
        "restore_endpoint": restore.endpoint, "restore_host": restore.host,
        "restore_expires": restore.expires, "migration_sha": migration_sha,
    }

def verify_context():
    require(env("GITHUB_REPOSITORY") == "alexoaraujo/sistema-agenciador"
            and env("GITHUB_EVENT_NAME") == "workflow_dispatch"
            and env("GITHUB_REF") == "refs/heads/main"
            and re.fullmatch(r"[0-9a-f]{40}", env("GITHUB_SHA"))
            and env("APPROVED_SHA") == env("GITHUB_SHA"), "UNTRUSTED_EXECUTOR")

def b2_binding():
    require(env("AGENCY_B2_BUCKET") == BUCKET and env("AGENCY_B2_BUCKET_ID") == BUCKET_ID
            and env("AGENCY_B2_PREFIX") == "sistema-agenciador/backups/"
            and env("AGENCY_B2_REGION") == "us-east-005" and env("AGENCY_B2_ENDPOINT") == ENDPOINT,
            "B2_BINDING_REJECTED")

def b2_json(url, authorization, body=None):
    request = urllib.request.Request(url,
        headers={"Authorization": authorization, "Content-Type": "application/json"},
        data=None if body is None else json.dumps(body).encode())
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect(),
        urllib.request.HTTPSHandler(context=ssl.create_default_context()))
    try:
        with opener.open(request, timeout=20) as response:
            return json.loads(response.read(1024 * 1024))
    except urllib.error.HTTPError as error:
        raise ValueError("B2_HTTP_" + str(error.code)) from None
    except Exception:
        raise ValueError("B2_TRANSPORT_FAILED") from None

def attest_b2(mode):
    b2_binding()
    auth = base64.b64encode((env("AWS_ACCESS_KEY_ID") + ":" +
                             env("AWS_SECRET_ACCESS_KEY")).encode()).decode()
    result = b2_json("https://api.backblazeb2.com/b2api/v4/b2_authorize_account", "Basic " + auth)
    api = result["apiInfo"]["storageApi"]
    allowed = api["allowed"]
    require(api["s3ApiUrl"] == ENDPOINT and allowed["buckets"] == [{"id": BUCKET_ID, "name": BUCKET}]
            and allowed["namePrefix"] == env("AGENCY_B2_PREFIX"), "B2_KEY_SCOPE_REJECTED")
    common = {"listBuckets", "readBucketRetentions"}
    required = common | ({"writeFiles", "writeFileRetentions"} if mode == "backup"
                         else {"readFiles", "readFileRetentions"})
    capabilities = set(allowed["capabilities"])
    require(required <= capabilities <= required | {"readBuckets", "listFiles", "readBucketEncryption"},
            "B2_KEY_CAPABILITIES_REJECTED")
    api_url = api["apiUrl"]
    require(re.fullmatch(r"https://api[0-9]+\.backblazeb2\.com", api_url), "B2_API_HOST_REJECTED")
    buckets = b2_json(api_url + "/b2api/v4/b2_list_buckets", result["authorizationToken"],
                      {"accountId": result["accountId"], "bucketId": BUCKET_ID})["buckets"]
    require(len(buckets) == 1 and buckets[0]["bucketId"] == BUCKET_ID
            and buckets[0]["bucketName"] == BUCKET and buckets[0]["bucketType"] == "allPrivate",
            "B2_BUCKET_PRIVACY_REJECTED")
    lock = buckets[0]["fileLockConfiguration"]
    require(lock["isClientAuthorizedToRead"] is True and lock["value"]["isFileLockEnabled"] is True,
            "B2_OBJECT_LOCK_REJECTED")

def aws(operation, args):
    b2_binding()
    require(operation in ("put-object", "get-object", "get-object-retention"), "B2_OPERATION_REJECTED")
    args = list(args)
    mounts = []
    if operation == "put-object":
        index = args.index("--body") + 1
        path = pathlib.Path(args[index]).resolve()
        require(path.is_file() and path.name == "agency.tar.age", "CIPHERTEXT_PATH_REJECTED")
        mounts = ["--mount", "type=bind,source=" + str(path) + ",target=/custody.age,readonly"]
        args[index] = "/custody.age"
    elif operation == "get-object":
        path = pathlib.Path(args[-1]).resolve()
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        os.close(fd)
        mounts = ["--mount", "type=bind,source=" + str(path) + ",target=/custody.age"]
        args[-1] = "/custody.age"
    child = {key: env(key) for key in ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY")}
    child.update(AWS_REQUEST_CHECKSUM_CALCULATION="WHEN_REQUIRED",
                 AWS_RESPONSE_CHECKSUM_VALIDATION="WHEN_REQUIRED",
                 AWS_EC2_METADATA_DISABLED="true", AWS_PAGER="", HOME="/tmp")
    image = env("AGENCY_AWS_IMAGE_ID")
    require(re.fullmatch(r"sha256:[0-9a-f]{64}", image), "INVALID_AUDITED_AWS_IMAGE_ID")
    observed = call(["docker", "image", "inspect", "--format", "{{.Id}} {{.Os}}/{{.Architecture}}", image]).decode().strip()
    require(observed == image + " linux/amd64", "AUDITED_AWS_IMAGE_MISMATCH")
    command = ["docker", "run", "--pull=never", "--rm", "--platform", "linux/amd64", "--read-only",
        "--tmpfs", "/tmp:rw,noexec,nosuid,size=64m", "--cap-drop", "ALL",
        "--security-opt", "no-new-privileges", "--user", str(os.getuid()) + ":" + str(os.getgid()),
        *sum((["-e", key] for key in child), []), *mounts, image, "--no-cli-pager",
        "--endpoint-url", ENDPOINT, "--region", "us-east-005", "--output", "json",
        "s3api", operation, *args]
    return json.loads(call(command, child_env={**os.environ, **child}) or b"{}")

def output(**values):
    with open(env("GITHUB_OUTPUT"), "a", encoding="utf-8") as stream:
        for key, value in values.items():
            require("\n" not in str(value) and "\r" not in str(value), "INVALID_OUTPUT")
            stream.write(f"{key}={value}\n")

def object_key():
    run_id, attempt = env("GITHUB_RUN_ID"), env("GITHUB_RUN_ATTEMPT")
    require(run_id.isdigit() and attempt.isdigit(), "INVALID_RUN")
    return env("AGENCY_B2_PREFIX") + "p2/" + env("GITHUB_SHA") + "/" + run_id + "-" + attempt + "/agency.tar.age"

def require_audited_toolchain():
    image = env("AGENCY_PG_IMAGE_ID")
    require(re.fullmatch(r"sha256:[0-9a-f]{64}", image), "INVALID_AUDITED_IMAGE_ID")
    observed = call(["docker", "image", "inspect", "--format", "{{.Id}} {{.Os}}/{{.Architecture}}", image]).decode().strip()
    require(observed == image + " linux/amd64", "AUDITED_IMAGE_MISMATCH")
    executable = shutil.which("age")
    require(executable and sha(pathlib.Path(executable)) == env("AGENCY_AGE_SHA256"), "AUDITED_AGE_MISMATCH")

def backup(tmp):
    verify_context()
    binding = verify_bindings()
    require_audited_toolchain()
    attest_b2("backup")
    config = pg_env(env("AGENCY_BACKUP_DATABASE_URL"), binding["source_host"],
                    "agenciador_db", "agenciador_backup_login")
    recipient = env("AGENCY_BACKUP_RECIPIENT_PUBLIC_KEY").strip()
    require(re.fullmatch(r"age1[0-9a-z]{58}", recipient), "AGE_RECIPIENT_REQUIRED")
    days = env("AGENCY_B2_RETENTION_DAYS")
    require(days.isdigit() and 1 <= int(days) <= 90, "RETENTION_APPROVAL_REQUIRED")
    args, child = pg_command(config, ["psql", "-XqAt", "-v", "ON_ERROR_STOP=1"])
    with subprocess.Popen(args, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                          stderr=subprocess.DEVNULL, text=True, env=child) as session:
        def query(statement):
            session.stdin.write(statement + "\n")
            session.stdin.flush()
            line = session.stdout.readline().strip()
            require(bool(line), "SNAPSHOT_SESSION_FAILED")
            return line
        try:
            session.stdin.write("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;\nSET LOCAL timezone='UTC';\n")
            require(query(source_guard(binding["migration_sha"])) == "t", "SOURCE_GUARD_REJECTED")
            snapshot = query("SELECT pg_export_snapshot();")
            require(re.fullmatch(r"[0-9A-Fa-f-]+", snapshot), "INVALID_SNAPSHOT")
            manifest_tables = json.loads(query(baseline_sql()))
            require(set(manifest_tables) == set(TABLES), "BASELINE_INCOMPLETE")
            dump = tmp / "agency.dump"
            args, child = pg_command(config, ["pg_dump", "--format=custom", "--schema=agency",
                                               "--enable-row-security", "--snapshot=" + snapshot])
            with dump.open("wb") as stream:
                call(args, output=stream, child_env=child)
        finally:
            try:
                session.stdin.write("ROLLBACK;\n\\q\n")
                session.stdin.flush()
            except BrokenPipeError:
                pass
            session.wait(timeout=20)
            require(session.returncode == 0, "SNAPSHOT_SESSION_EXIT_FAILED")
    require(dump.stat().st_size > 0, "EMPTY_DUMP")
    manifest = {
        "schema": 2, "executor_sha": env("GITHUB_SHA"),
        "migration_source_sha": binding["migration_sha"],
        "source_branch": binding["source_branch"], "source_endpoint": binding["source_endpoint"],
        "source_host": binding["source_host"], "source_expires": binding["source_expires"],
        "restore_branch": binding["restore_branch"], "restore_endpoint": binding["restore_endpoint"],
        "restore_host": binding["restore_host"], "restore_expires": binding["restore_expires"],
        "dump_sha256": sha(dump), "tables": manifest_tables,
    }
    (tmp / "manifest.json").write_text(json.dumps(manifest, sort_keys=True), encoding="utf-8")
    bundle = tmp / "agency.tar"
    with tarfile.open(bundle, "w") as archive:
        archive.add(dump, arcname="agency.dump")
        archive.add(tmp / "manifest.json", arcname="manifest.json")
    cipher = tmp / "agency.tar.age"
    call(["age", "-r", recipient, "-o", str(cipher), str(bundle)])
    fingerprint = sha(cipher)
    retention = (dt.datetime.now(dt.timezone.utc) + dt.timedelta(days=int(days))).isoformat()
    with cipher.open("rb") as stream:
        md5 = base64.b64encode(hashlib.file_digest(
            stream, lambda: hashlib.md5(usedforsecurity=False)).digest()).decode()
    result = aws("put-object", ["--bucket", BUCKET, "--key", object_key(), "--body", str(cipher),
        "--content-md5", md5, "--object-lock-mode", "COMPLIANCE",
        "--object-lock-retain-until-date", retention])
    version = result.get("VersionId", "")
    require(bool(version) and version != "null", "B2_VERSION_MISSING")
    output(key=object_key(), version=version, fingerprint=fingerprint,
           writer_id_hash=hashlib.sha256(env("AWS_ACCESS_KEY_ID").encode()).hexdigest())
    print("PASS_P2_ENCRYPTED_B2_UPLOAD_VERSIONED", fingerprint)

def verify_object(key, version, fingerprint, tmp, expected_key=None):
    require(key == (expected_key or object_key()) and re.fullmatch(r"[0-9a-f]{64}", fingerprint),
            "INVALID_BACKUP_REFERENCE")
    ref = ["--bucket", BUCKET, "--key", key, "--version-id", version]
    cipher = tmp / "agency.tar.age"
    meta = aws("get-object", [*ref, str(cipher)])
    require(meta.get("VersionId") == version and sha(cipher) == fingerprint, "B2_READBACK_MISMATCH")
    retention = aws("get-object-retention", ref).get("Retention", {})
    until = dt.datetime.fromisoformat(retention["RetainUntilDate"].replace("Z", "+00:00"))
    require(retention.get("Mode") == "COMPLIANCE" and until > dt.datetime.now(dt.timezone.utc),
            "B2_RETENTION_NOT_VERIFIED")
    return cipher

def readback(tmp):
    verify_context()
    attest_b2("readback")
    require(hashlib.sha256(env("AWS_ACCESS_KEY_ID").encode()).hexdigest() != env("WRITER_ID_HASH"),
            "B2_CREDENTIAL_REUSE")
    verify_object(env("BACKUP_KEY"), env("BACKUP_VERSION"), env("BACKUP_FINGERPRINT"), tmp)
    reader_hash = hashlib.sha256(env("AWS_ACCESS_KEY_ID").encode()).hexdigest()
    output(reader_id_hash=reader_hash)
    print("PASS_P2_INDEPENDENT_B2_READBACK_SHA256_COMPLIANCE", env("BACKUP_FINGERPRINT"))

def readback_existing(tmp):
    verify_context()
    attest_b2("readback")
    writer_hash = hashlib.sha256(env("AGENCY_B2_WRITE_KEY_ID").encode()).hexdigest()
    require(writer_hash == PRESERVED_WRITER_ID_SHA256, "B2_WRITER_ID_MISMATCH")
    reader_hash = hashlib.sha256(env("AWS_ACCESS_KEY_ID").encode()).hexdigest()
    require(reader_hash != writer_hash, "B2_CREDENTIAL_REUSE")
    require(env("BACKUP_KEY") == PRESERVED_BACKUP_KEY
            and env("BACKUP_VERSION") == PRESERVED_BACKUP_VERSION
            and env("BACKUP_FINGERPRINT") == PRESERVED_BACKUP_FINGERPRINT,
            "PRESERVED_BACKUP_REFERENCE_REJECTED")
    verify_object(PRESERVED_BACKUP_KEY, PRESERVED_BACKUP_VERSION,
                  PRESERVED_BACKUP_FINGERPRINT, tmp, expected_key=PRESERVED_BACKUP_KEY)
    output(reader_id_hash=reader_hash)
    print("PASS_P2_PRESERVED_B2_READBACK_SHA256_COMPLIANCE", PRESERVED_BACKUP_FINGERPRINT)

def unpack(bundle, directory):
    with tarfile.open(bundle, "r:") as archive:
        members = archive.getmembers()
        require(len(members) == 2 and {member.name for member in members} == {"agency.dump", "manifest.json"}
                and all(member.isfile() and not member.issym() and not member.islnk() for member in members),
                "INVALID_BUNDLE")
        for member in members:
            source = archive.extractfile(member)
            require(source is not None, "INVALID_BUNDLE_MEMBER")
            with source, (directory / member.name).open("wb") as target:
                shutil.copyfileobj(source, target)

def restore(tmp, existing=False):
    verify_context()
    binding = verify_bindings()
    require_audited_toolchain()
    attest_b2("restore")
    restore_hash = hashlib.sha256(env("AWS_ACCESS_KEY_ID").encode()).hexdigest()
    if existing:
        writer_hash = hashlib.sha256(env("AGENCY_B2_WRITE_KEY_ID").encode()).hexdigest()
        require(writer_hash == PRESERVED_WRITER_ID_SHA256, "B2_WRITER_ID_MISMATCH")
        reader_hash = env("AGENCY_B2_READ_KEY_ID_HASH")
        require(re.fullmatch(r"[0-9a-f]{64}", reader_hash), "B2_READBACK_ID_HASH_INVALID")
        require(restore_hash not in (writer_hash, reader_hash), "B2_RESTORE_CREDENTIAL_REUSE")
        require(env("BACKUP_KEY") == PRESERVED_BACKUP_KEY
                and env("BACKUP_VERSION") == PRESERVED_BACKUP_VERSION
                and env("BACKUP_FINGERPRINT") == PRESERVED_BACKUP_FINGERPRINT,
                "PRESERVED_BACKUP_REFERENCE_REJECTED")
    else:
        require(restore_hash not in (env("WRITER_ID_HASH"), env("READER_ID_HASH")),
                "B2_RESTORE_CREDENTIAL_REUSE")
    cipher = verify_object(env("BACKUP_KEY"), env("BACKUP_VERSION"), env("BACKUP_FINGERPRINT"), tmp,
                           expected_key=PRESERVED_BACKUP_KEY if existing else None)
    identity = tmp / "identity.txt"
    identity.write_text(env("AGENCY_BACKUP_DECRYPTION_KEY").strip() + "\n", encoding="utf-8")
    require(re.fullmatch(r"AGE-SECRET-KEY-1[0-9A-Z]+\n", identity.read_text(encoding="utf-8")),
            "AGE_IDENTITY_REQUIRED")
    bundle = tmp / "agency.tar"
    call(["age", "-d", "-i", str(identity), "-o", str(bundle), str(cipher)])
    unpack(bundle, tmp)
    manifest = json.loads((tmp / "manifest.json").read_text(encoding="utf-8"))
    expected_binding = PRESERVED_MANIFEST if existing else {
        "executor_sha": env("GITHUB_SHA"),
        "migration_source_sha": binding["migration_sha"],
        "source_branch": binding["source_branch"], "source_endpoint": binding["source_endpoint"],
        "source_host": binding["source_host"], "restore_branch": binding["restore_branch"],
        "restore_endpoint": binding["restore_endpoint"], "restore_host": binding["restore_host"],
    }
    require(manifest.get("schema") == 2
            and all(manifest.get(key) == value for key, value in expected_binding.items())
            and manifest.get("dump_sha256") == sha(tmp / "agency.dump")
            and set(manifest.get("tables", {})) == set(TABLES), "RESTORE_MANIFEST_MISMATCH")
    config = pg_env(env("AGENCY_RESTORE_DATABASE_URL"), binding["restore_host"],
                    "agenciador_restore_db", "agenciador_restore_login")
    require(psql(config, "SELECT " + restore_login_roles_guard()) == "t",
            "NEON_RESTORE_LOGIN_ROLES_MISSING")
    empty = """SELECT current_setting('server_version_num')::int/10000=19
      AND current_database()='agenciador_restore_db'
      AND session_user='agenciador_restore_login' AND current_user='agenciador_restore_login'
      AND to_regnamespace('agency') IS NULL
      AND NOT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname NOT IN ('pg_catalog','information_schema','public')
          AND n.nspname NOT LIKE 'pg_toast%' AND n.nspname NOT LIKE 'pg_temp%'
          AND c.relkind IN ('r','p','v','m','S','f'))
      AND pg_has_role(session_user,'agenciador_owner','SET')
      AND pg_has_role(session_user,'agenciador_backup_login','SET')
      AND has_database_privilege('agenciador_owner',current_database(),'CREATE')
      AND has_database_privilege(session_user,current_database(),'CONNECT')
      AND NOT has_database_privilege('public',current_database(),'CONNECT')
      AND (SELECT pg_get_userbyid(datdba)='agenciador_db_owner'
        FROM pg_database WHERE datname=current_database())
      AND (SELECT NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole
        AND NOT rolcreatedb AND NOT rolreplication AND NOT rolinherit AND rolcanlogin
        FROM pg_roles WHERE rolname=session_user)
      AND NOT pg_has_role(session_user,'agenciador_migrator','MEMBER')
      AND NOT pg_has_role(session_user,'agenciador_runtime','MEMBER')
      AND NOT pg_has_role(session_user,'agenciador_audit_reader','MEMBER')
      AND NOT pg_has_role(session_user,'neon_superuser','MEMBER');"""
    require(psql(config, empty) == "t", "NEON_RESTORE_TARGET_NOT_EMPTY_OR_UNBOUND")
    args, child = pg_command(config, ["pg_restore", "--single-transaction", "--exit-on-error",
                                       "--no-owner", "--role=agenciador_owner",
                                       "--dbname=agenciador_restore_db"])
    call(args, data=(tmp / "agency.dump").read_bytes(), child_env=child, timeout=900)
    restored = json.loads(psql(config, restore_fingerprint_sql()))
    require(compare_fingerprints(manifest["tables"], restored), "RESTORED_DATA_FINGERPRINT_MISMATCH")
    restored_guard = (restore_guard(
        PRESERVED_MIGRATION_SOURCE_SHA,
        expected_migrations=PRESERVED_EXPECTED_MIGRATIONS,
        include_commission_ceiling=False,
    ) if existing else restore_guard(binding["migration_sha"]))
    require(psql(config, "SET ROLE agenciador_owner; " + restored_guard) == "t",
            "RESTORED_PG19_RLS_ACL_LEDGER_DELIVERY_GUARD")
    require(psql(config, "SET ROLE agenciador_owner; SELECT count(*)=1 FROM agency.companies WHERE name='PEOS P2 SYNTHETIC';") == "t",
            "RESTORED_SYNTHETIC_FIXTURE_MISSING")
    print("PASS_P2_REMOTE_POSTGRES19_RESTORE_DATA_RLS_ACL_LEDGER_DELIVERY")
    print("PASS_P2_REMOTE_RESTORE_FINGERPRINT", env("BACKUP_FINGERPRINT"))
    print("P2_BRANCHES_RETAINED_UNTIL_NEON_LEASE_EXPIRY")

def selftest():
    now = dt.datetime.now(dt.timezone.utc)
    require(re.fullmatch(r"[0-9a-f]{64}", PRESERVED_WRITER_ID_SHA256) is not None,
            "SELFTEST_PRESERVED_WRITER_ID_HASH")
    login_guard = restore_login_roles_guard()
    require(all(name in login_guard for name in
                ("agenciador_runtime_login", "agenciador_migrator_login", "agenciador_audit_login"))
            and "'SET'" in login_guard and "'MEMBER'" in login_guard
            and "pg_auth_members" in login_guard and "admin_option" in login_guard
            and "inherit_option" in login_guard and "set_option" in login_guard
            and "agenciador_audit_reader" in login_guard
            and "agenciador_restore_login" in login_guard
            and "agenciador_backup_login" in login_guard
            and "rolbypassrls" in login_guard and "NOT EXISTS" in login_guard,
            "SELFTEST_RESTORE_LOGIN_ROLE_GUARD")
    expires = (now + dt.timedelta(hours=3)).strftime("%Y-%m-%dT%H:%M:%SZ")
    def sample(purpose, branch_id, endpoint_id):
        binding = Binding(branch_id, endpoint_id, endpoint_id + ".c-2.sa-east-1.aws.neon.tech", expires)
        branch = {"id": branch_id, "project_id": PROJECT, "parent_id": PRODUCTION, "default": False,
                  "protected": False, "current_state": "ready",
                  "name": "peos-p2-custody-" + purpose + "-selftest", "expires_at": expires}
        endpoint = {"id": endpoint_id, "project_id": PROJECT, "branch_id": branch_id,
                    "host": binding.host, "type": "read_write", "disabled": False, "pooler_enabled": False}
        return binding, (branch, endpoint)
    source, source_meta = sample("source", "br-aaaaaaaa", "ep-aaaaaaaa")
    restore, restore_meta = sample("restore", "br-bbbbbbbb", "ep-bbbbbbbb")
    validate_pair(source, restore, "br-cccccccc", "ep-cccccccc", "a" * 40, "a" * 40,
                  MIGRATION_SOURCE_SHA, source_meta, restore_meta, now)
    require(set(EXPECTED_MIGRATIONS) == {f"000{i}" for i in range(1, 10)}
            and EXPECTED_MIGRATIONS["0008"] == "523d9f20a2c8920dceab6962732f883e4bc3e4f4d9da99f3e009c8f123f64e27"
            and EXPECTED_MIGRATIONS["0009"] == "f9d7fe8b485c9f993a6553bfd1eb70d63d177f6766e6659e90f3931a977bb682",
            "SELFTEST_MIGRATION_0009_MANIFEST")
    require(PRESERVED_MANIFEST["migration_source_sha"] == PRESERVED_MIGRATION_SOURCE_SHA
            and set(PRESERVED_EXPECTED_MIGRATIONS) == {f"000{i}" for i in range(1, 8)}
            and all(PRESERVED_EXPECTED_MIGRATIONS[k] == EXPECTED_MIGRATIONS[k]
                    for k in PRESERVED_EXPECTED_MIGRATIONS),
            "SELFTEST_PRESERVED_MIGRATION_0007_MANIFEST")
    preserved_guard = restore_guard(
        PRESERVED_MIGRATION_SOURCE_SHA,
        expected_migrations=PRESERVED_EXPECTED_MIGRATIONS,
        include_commission_ceiling=False,
    )
    current_guard = restore_guard(MIGRATION_SOURCE_SHA)
    require("count(*)=7" in preserved_guard and "freights_commission_ceiling" not in preserved_guard
            and "p_commission_cents>p_freight_cents" not in preserved_guard
            and "count(*)=9" in current_guard and "freights_commission_ceiling" in current_guard,
            "SELFTEST_PRESERVED_VS_CURRENT_RESTORE_GUARDS")
    require("count(*)=9" in history_guard(MIGRATION_SOURCE_SHA)
            and "freights_commission_ceiling" in commission_ceiling_guard()
            and "p_commission_cents>p_freight_cents" in commission_ceiling_guard()
            and "count(*) = 9" in commission_ceiling_guard() and "count(DISTINCT source_commit) = 1" in commission_ceiling_guard(), "SELFTEST_MIGRATION_0009_GUARDS")
    fingerprint_sql = restore_fingerprint_sql()
    require(fingerprint_sql.startswith("SET ROLE agenciador_backup_login; "),
            "SELFTEST_RESTORE_FINGERPRINT_ROLE")
    require(all("agency." + table in fingerprint_sql for table in TABLES),
            "SELFTEST_RESTORE_FINGERPRINT_TABLES")
    for host, database, user in ((source.host, "agenciador_db", "agenciador_backup_login"),
                                 (restore.host, "agenciador_restore_db", "agenciador_restore_login")):
        url = "postgresql://" + user + ":synthetic@" + host + "/" + database + "?sslmode=verify-full&channel_binding=require"
        config = pg_env(url, host, database, user)
        require(config["PGSSLMODE"] == "verify-full" and config["PGCHANNELBINDING"] == "require",
                "SELFTEST_TLS")
        for bad in (url.replace("channel_binding=require", "channel_binding=disable"),
                    url.replace("verify-full", "require"),
                    url.replace(host, host.replace(".", "-pooler.", 1)),
                    url + "&options=x"):
            try:
                pg_env(bad, host, database, user)
            except ValueError:
                pass
            else:
                raise AssertionError("unsafe URL accepted")
    with tempfile.TemporaryDirectory() as directory:
        root = pathlib.Path(directory)
        (root / "agency.dump").write_bytes(b"synthetic")
        (root / "manifest.json").write_text("{}", encoding="utf-8")
        with tarfile.open(root / "good.tar", "w") as archive:
            archive.add(root / "agency.dump", arcname="agency.dump")
            archive.add(root / "manifest.json", arcname="manifest.json")
        unpack(root / "good.tar", root)
        with tarfile.open(root / "bad.tar", "w") as archive:
            archive.add(root / "agency.dump", arcname="../escape")
        try:
            unpack(root / "bad.tar", root)
        except ValueError:
            pass
        else:
            raise AssertionError("unsafe archive accepted")
    diagnostic_sample = (
        "pg_restore: error: could not execute query: ERROR: duplicate key value "
        "violates unique constraint 'private_constraint'\n"
        "DETAIL: Key (email)=(person@example.invalid) already exists.\n"
        "DETAIL: Failing row contains (sensitive-row-value).\n"
        "Command was: INSERT INTO agency.companies (name) VALUES ('sensitive customer');"
    )
    safe = "\n".join(sanitized_diagnostics(diagnostic_sample, {
        "PGPASSWORD": "synthetic-password", "DATABASE_URL": "postgresql://user:synthetic-password@host/db"
    }))
    require("duplicate key value" in safe and "INSERT INTO agency.companies" in safe
            and "sensitive customer" not in safe and "person@example.invalid" not in safe
            and "synthetic-password" not in safe and "sensitive-row-value" not in safe
            and "DETAIL: [REDACTED]" in safe, "SELFTEST_DIAGNOSTIC_REDACTION")
    require(not fingerprint_differences({"companies": [1, "a" * 64]}, {"companies": [1, "a" * 64]}),
            "SELFTEST_FINGERPRINT_EQUAL")
    differences = fingerprint_differences({"companies": [2, "a" * 64]}, {"companies": [1, "b" * 64]})
    require(len(differences) == 1 and "table=companies" in differences[0]
            and "expected_rows=2" in differences[0] and "actual_rows=1" in differences[0],
            "SELFTEST_FINGERPRINT_DIFF")
    print("PASS_P2_CUSTODY_FINGERPRINT_DIAGNOSTICS")
    print("PASS_P2_CUSTODY_SANITIZED_DIAGNOSTICS")
    print("PASS_P2_CUSTODY_EXECUTOR_SELFTEST")

def main():
    os.umask(0o077)
    mode = sys.argv[1] if len(sys.argv) > 1 else ""
    try:
        if mode == "selftest":
            selftest()
            return
        verify_context()
        with tempfile.TemporaryDirectory(prefix="agency-p2-custody-") as directory:
            root = pathlib.Path(directory)
            {"backup": backup, "readback": readback, "readback-existing": readback_existing, "restore": restore, "restore-existing": lambda path: restore(path, existing=True)}[mode](root)
        print("PASS_P2_LOCAL_TEMPORARY_CLEANUP")
    except Exception as error:
        safe = str(error) if isinstance(error, ValueError) and re.fullmatch(r"[A-Z0-9_ -]+", str(error)) else type(error).__name__
        print("BLOCKED_" + safe, file=sys.stderr)
        sys.exit(1)

if __name__ == "__main__":
    main()
