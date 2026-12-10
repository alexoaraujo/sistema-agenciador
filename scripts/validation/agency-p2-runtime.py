#!/usr/bin/env python3
"""Protected, read-only P2 direct PG19/libpq attestation. Never prints credentials."""
import datetime as dt
import json
import os
import pathlib
import re
import ssl
import subprocess
import sys
import tempfile
import urllib.error
import urllib.parse
import urllib.request
import uuid

PROJECT = "shiny-waterfall-35503890"
PRODUCTION = "br-muddy-sound-b6kuslay"
EXPECTED_MIGRATIONS = {
    "0001": "1667fd31ba9bbb1a556c52a7892e99f25cd7f9503df9566471dcfc385bc1ef25",
    "0002": "a1be30ccda5361cdf133d500272c7458490a224a495152ea0ca7b7378d04d6c9",
    "0003": "6b727f05e00b1ab5334016ef4ceb43a64686f1b04482ca6143f1e599c2a58d43",
    "0004": "677a9436cd6d83568d822d52004e24582d2a98b2e3209f7309039aff66b9a8b0",
    "0005": "4e788b862cc4b0ad8f5a9a5c319403df9983c6139bf78aad324072fd951624b2",
    "0006": "6cfc6c020c424744437c575ed26e23f43042c2d4d1f84ed05288d33cd8451563",
    "0007": "467abce310102540782b84a72a2d78f3c2566da31def033126b61af28abb9766",
    "0008": "523d9f20a2c8920dceab6962732f883e4bc3e4f4d9da99f3e009c8f123f64e27",
    "0009": "d2ab6250ae21381dc94a5e97387a944077508dbfc7ba5a5706450db7f717c084",
}

RUNTIME_POLICY_QUERY = """SELECT count(*) = 5 AND count(DISTINCT tablename) = 5
   AND coalesce(bool_and(
       tablename IN ('companies','drivers','vehicles','loads','freights')
       AND policyname = 'runtime_read' AND permissive = 'PERMISSIVE'
       AND roles = ARRAY['agenciador_runtime']::name[] AND cmd = 'SELECT'
       AND qual = 'agency.is_owner()' AND with_check IS NULL
   ), false)
FROM pg_catalog.pg_policies
WHERE schemaname = 'agency'
  AND roles && ARRAY['agenciador_runtime','agenciador_runtime_login','public']::name[]"""


class PreflightBlocked(ValueError):
    """Only internally selected, non-sensitive reason codes may be emitted."""

def require(ok, reason):
    if not ok:
        raise PreflightBlocked(reason)

def reason_code(error, stage):
    if isinstance(error, PreflightBlocked):
        return error.args[0]
    if isinstance(error, urllib.error.HTTPError):
        status = error.code
        return stage + "_HTTP_" + str(status) if status in (401, 403, 404, 429, 500, 502, 503, 504) else stage + "_HTTP_OTHER"
    if isinstance(error, urllib.error.URLError):
        return stage + "_TRANSPORT"
    if isinstance(error, (TimeoutError, subprocess.TimeoutExpired)):
        return stage + "_TIMEOUT"
    return stage + "_ERROR"

def checked(stage, operation, *args):
    try:
        return operation(*args)
    except Exception as error:
        raise PreflightBlocked(reason_code(error, stage)) from None

def instant(value):
    require(bool(re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z", value)), "INVALID_LEASE")
    return dt.datetime.fromisoformat(value.replace("Z", "+00:00"))

def binding(branch, endpoint, host, expires, now):
    require(re.fullmatch(r"br-[a-z0-9-]{8,60}", branch) and branch != PRODUCTION, "BRANCH_REJECTED")
    require(re.fullmatch(r"ep-[a-z0-9-]{8,60}", endpoint), "ENDPOINT_REJECTED")
    require(host == endpoint + ".c-2.sa-east-1.aws.neon.tech", "HOST_REJECTED")
    require(dt.timedelta(minutes=5) < instant(expires) - now <= dt.timedelta(hours=24), "LEASE_REJECTED")

def config(url, host):
    parsed = urllib.parse.urlsplit(url)
    password = urllib.parse.unquote(parsed.password or "")
    require(
        parsed.scheme in ("postgres", "postgresql")
        and parsed.hostname == host
        and parsed.port in (None, 5432)
        and parsed.path == "/agenciador_db"
        and parsed.username == "agenciador_runtime_login"
        and bool(password)
        and "\n" not in password
        and "\r" not in password
        and not parsed.fragment
        and urllib.parse.parse_qs(parsed.query, strict_parsing=True, keep_blank_values=True)
            == {"sslmode": ["verify-full"], "channel_binding": ["require"]},
        "URL_REJECTED",
    )
    return {
        "PGHOST": host,
        "PGPORT": "5432",
        "PGDATABASE": "agenciador_db",
        "PGUSER": "agenciador_runtime_login",
        "PGPASSWORD": password,
        "PGSSLMODE": "verify-full",
        "PGSSLROOTCERT": "system",
        "PGCHANNELBINDING": "require",
        "PGGSSENCMODE": "disable",
        "PGSSLMINPROTOCOLVERSION": "TLSv1.2",
        "PGCONNECT_TIMEOUT": "15",
    }

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None

def read_neon(path, token):
    request = urllib.request.Request(
        "https://console.neon.tech/api/v2/projects/" + PROJECT + path,
        headers={"Authorization": "Bearer " + token, "Accept": "application/json"},
    )
    opener = urllib.request.build_opener(
        urllib.request.ProxyHandler({}),
        NoRedirect(),
        urllib.request.HTTPSHandler(context=ssl.create_default_context()),
    )
    with opener.open(request, timeout=15) as response:
        return json.loads(response.read(1024 * 1024))

def attest(branch, endpoint, host, expires, token):
    branch_data = checked("NEON_BRANCH", read_neon, "/branches/" + branch, token).get("branch", {})
    require(
        branch_data["id"] == branch
        and branch_data["project_id"] == PROJECT
        and branch_data["parent_id"] == PRODUCTION
        and branch_data["default"] is False
        and branch_data["name"].startswith("peos-p2-")
        and branch_data["current_state"] == "ready"
        and instant(branch_data["expires_at"]) == instant(expires),
        "BRANCH_READBACK_REJECTED",
    )
    endpoint_data = checked("NEON_ENDPOINT", read_neon, "/endpoints/" + endpoint, token).get("endpoint", {})
    require(
        endpoint_data["id"] == endpoint
        and endpoint_data["branch_id"] == branch
        and endpoint_data["project_id"] == PROJECT
        and endpoint_data["host"] == host
        and endpoint_data["type"] == "read_write"
        and endpoint_data["disabled"] is False,
        "ENDPOINT_READBACK_REJECTED",
    )

def manifest_contract():
    require(list(EXPECTED_MIGRATIONS) == [f"{index:04}" for index in range(1, 10)], "MANIFEST_REJECTED")
    require(all(re.fullmatch(r"[0-9a-f]{64}", digest) for digest in EXPECTED_MIGRATIONS.values()), "MANIFEST_HASH_REJECTED")
    return EXPECTED_MIGRATIONS

def run():
    env = os.environ
    require(
        env.get("GITHUB_REPOSITORY") == "alexoaraujo/sistema-agenciador"
        and env.get("GITHUB_EVENT_NAME") == "workflow_dispatch"
        and env.get("GITHUB_REF") == "refs/heads/main"
        and re.fullmatch(r"[0-9a-f]{40}", env.get("GITHUB_SHA", ""))
        and env.get("APPROVED_SHA") == env["GITHUB_SHA"],
        "CONTEXT_REJECTED",
    )
    branch, endpoint, host, expires = (
        env[key] for key in (
            "AGENCY_P2_BRANCH_ID",
            "AGENCY_P2_ENDPOINT_ID",
            "AGENCY_P2_DB_HOST",
            "AGENCY_P2_LEASE_EXPIRES_AT",
        )
    )
    checked("BINDING", binding, branch, endpoint, host, expires, dt.datetime.now(dt.timezone.utc))
    token = env.get("AGENCY_P2_NEON_METADATA_TOKEN", "")
    require(bool(token) and not any(ch.isspace() for ch in token), "METADATA_TOKEN_MISSING_OR_INVALID")
    url = env.get("AGENCY_P2_RUNTIME_DATABASE_URL", "")
    require(bool(url), "RUNTIME_URL_MISSING")
    config_values = checked("RUNTIME_URL", config, url, host)
    checked("NEON_METADATA", attest, branch, endpoint, host, expires, token)
    print("PASS_P2_METADATA_AND_URL_CONTRACT", flush=True)
    image = env["AGENCY_PG_IMAGE_ID"]
    require(bool(re.fullmatch(r"sha256:[0-9a-f]{64}", image)), "IMAGE_REJECTED")
    observed = subprocess.check_output(
        ["docker", "image", "inspect", "--format", "{{.Id}} {{.Os}}/{{.Architecture}}", image],
        timeout=15,
    ).decode().strip()
    require(observed == image + " linux/amd64", "IMAGE_REJECTED")

    expected = json.dumps(manifest_contract(), sort_keys=True, separators=(",", ":"))
    query = f"""BEGIN READ ONLY;
SET LOCAL statement_timeout='15s';
SET LOCAL ROLE agenciador_runtime;
SELECT
 session_user='agenciador_runtime_login'
 AND current_user='agenciador_runtime'
 AND current_database()='agenciador_db'
 AND current_setting('server_version_num')::int BETWEEN 190000 AND 199999
 AND (SELECT count(*)=2 AND coalesce(bool_and(
      NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole AND NOT rolcreatedb
      AND NOT rolreplication AND NOT rolinherit
      AND rolcanlogin=(rolname='agenciador_runtime_login')
     ),false)
     FROM pg_roles WHERE rolname IN ('agenciador_runtime','agenciador_runtime_login'))
 AND pg_has_role(session_user,'agenciador_runtime','SET')
 AND NOT pg_has_role(session_user,'agenciador_owner','MEMBER')
 AND NOT pg_has_role(session_user,'agenciador_migrator','MEMBER')
 AND NOT pg_has_role(session_user,'agenciador_audit_reader','MEMBER')
 AND NOT EXISTS (SELECT 1 FROM pg_roles ns WHERE ns.rolname='neon_superuser' AND pg_has_role(session_user,ns.oid,'MEMBER'))
 AND NOT agency.is_owner()
 AND (SELECT count(*)=10
      AND array_agg(c.relname::text ORDER BY c.relname)=ARRAY[
       'audit_events','commission_receipts','commission_reversals','companies','drivers',
       'freights','loads','owner_identity','schema_migrations','vehicles'
      ]::text[]
      AND coalesce(bool_and(
       c.relrowsecurity AND c.relforcerowsecurity
       AND pg_get_userbyid(c.relowner)='agenciador_owner'
       AND NOT has_table_privilege(current_user,c.oid,'INSERT,UPDATE,DELETE,TRUNCATE')
      ),false)
      FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='agency' AND c.relkind='r')
 AND ({RUNTIME_POLICY_QUERY})
 AND (SELECT count(*)=1 AND coalesce(bool_and(
      p.prosecdef AND p.provolatile='s'
      AND pg_get_userbyid(p.proowner)='agenciador_owner'
      AND p.proconfig=ARRAY['search_path=pg_catalog, pg_temp']
      AND has_function_privilege(current_user,p.oid,'EXECUTE')
      AND NOT EXISTS (
       SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
       WHERE a.grantee=0 AND a.privilege_type='EXECUTE'
      )
     ),false)
     FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
     WHERE n.nspname='agency' AND p.proname='is_owner' AND p.pronargs=0)
 AND NOT has_table_privilege(current_user,'agency.schema_migrations','SELECT')

 AND agency.migration_history_matches('{expected}'::jsonb)
;
ROLLBACK;"""

    with tempfile.TemporaryDirectory(prefix="agency-p2-libpq-") as temp_dir:
        env_file = pathlib.Path(temp_dir) / "libpq.env"
        fd = os.open(env_file, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as stream:
            for key, value in config_values.items():
                require("\n" not in value and "\r" not in value, "ENV_VALUE_REJECTED")
                stream.write(key + "=" + value + "\n")
        container_name = "agency-p2-probe-" + uuid.uuid4().hex
        try:
            child = subprocess.run(
                [
                    "docker", "run", "--pull=never", "--rm", "-i",
                    "--name", container_name, "--env-file", str(env_file),
                    image, "psql", "-XqAt", "-v", "ON_ERROR_STOP=1",
                ],
                input=query.encode(),
                capture_output=True,
                timeout=45,
                env=os.environ.copy(),
            )
            # The successful libpq connection itself enforces verify-full and
            # SCRAM channel binding; GSS encryption is disabled. pg_stat_ssl
            # observes the backend hop, not the client-to-Neon-proxy TLS hop.
            # Never print libpq stderr or stdout: they may contain sensitive data.
            require(child.returncode == 0, "LIBPQ_OR_SQL_EXECUTION_REJECTED")
            require(child.stdout.strip() == b"t", "RUNTIME_CATALOG_REJECTED")
        finally:
            subprocess.run(
                ["docker", "rm", "-f", container_name],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                timeout=15,
            )
            remaining = subprocess.run(
                ["docker", "ps", "-aq", "--filter", "name=^/" + container_name + "$"],
                capture_output=True,
                timeout=15,
            )
            require(remaining.returncode == 0 and not remaining.stdout.strip(), "CLIENT_CONTAINER_RESIDUE")
    require(not pathlib.Path(temp_dir).exists(), "ENV_FILE_RESIDUE")

    checked("NEON_POSTCHECK", attest, branch, endpoint, host, expires, token)
    print("PASS_P2_DIRECT_TLS_PG19_RUNTIME_RLS_MANIFEST_READ_ONLY")

def selftest():
    now = dt.datetime(2026, 11, 30, 12, tzinfo=dt.timezone.utc)
    branch = "br-synthetic-123"
    endpoint = "ep-synthetic-123"
    host = endpoint + ".c-2.sa-east-1.aws.neon.tech"
    expiry = "2026-11-30T13:00:00Z"
    binding(branch, endpoint, host, expiry, now)
    url = "postgresql://agenciador_runtime_login:synthetic@" + host + "/agenciador_db?sslmode=verify-full&channel_binding=require"
    tls_config = config(url, host)
    require(all(tls_config[key] == value for key, value in {
        "PGSSLROOTCERT": "system",
        "PGSSLMODE": "verify-full",
        "PGCHANNELBINDING": "require",
        "PGGSSENCMODE": "disable",
        "PGSSLMINPROTOCOLVERSION": "TLSv1.2",
    }.items()), "SELFTEST")
    for bad in (
        url.replace("verify-full", "require"),
        url.replace(endpoint, endpoint + "-pooler"),
        url + "&options=x",
        url.replace("agenciador_runtime_login", "agenciador_owner"),
        url.replace("&channel_binding=require", ""),
    ):
        try:
            config(bad, host)
        except ValueError:
            continue
        raise ValueError("UNSAFE_URL_ACCEPTED")
    for args in (
        (PRODUCTION, endpoint, host, expiry, now),
        (branch, endpoint, host, "2026-11-30T11:00:00Z", now),
        (branch, endpoint, host + "-pooler", expiry, now),
    ):
        try:
            binding(*args)
        except ValueError:
            continue
        raise ValueError("UNSAFE_LEASE_ACCEPTED")
    # Independent expected parent from Neon project readback, not the constant under test.
    from unittest.mock import patch
    expected_parent = "br-muddy-sound-b6kuslay"
    require(PRODUCTION == expected_parent, "PRODUCTION_ID_MISMATCH")
    def reject(operation, code, *args):
        try:
            operation(*args)
        except PreflightBlocked as error:
            require(str(error) == code, "UNEXPECTED_REJECTION")
        else:
            raise ValueError("UNSAFE_METADATA_ACCEPTED")
    reject(binding, "BRANCH_REJECTED", expected_parent, endpoint, host, expiry, now)
    bd = {"id": branch, "project_id": PROJECT, "parent_id": expected_parent,
          "default": False, "name": "peos-p2-synthetic", "current_state": "ready",
          "expires_at": expiry}
    ed = {"id": endpoint, "project_id": PROJECT, "branch_id": branch,
          "host": host, "type": "read_write", "disabled": False}
    def mock_attest(branch_data, endpoint_data):
        with patch(__name__ + ".read_neon", side_effect=[{"branch": branch_data}, {"endpoint": endpoint_data}]):
            attest(branch, endpoint, host, expiry, "synthetic")
    mock_attest(bd, ed)
    for changes in ({"parent_id": "br-muddy-snow-b6kuslay"}, {"default": True},
                    {"parent_id": branch}, {"project_id": "wrong-project"},
                    {"expires_at": "2026-11-30T14:00:00Z"}):
        reject(mock_attest, "BRANCH_READBACK_REJECTED", {**bd, **changes}, ed)
    for changes in ({"branch_id": expected_parent}, {"host": host+"-pooler"},
                    {"disabled": True}, {"type": "read_only"}):
        reject(mock_attest, "ENDPOINT_READBACK_REJECTED", bd, {**ed, **changes})
    print("PASS_P2_NEON_PARENT_AND_ENDPOINT_METADATA_SYNTHETIC")
    manifest_contract()
    sensitive = "synthetic-secret-never-emit"
    require(reason_code(ValueError(sensitive), "RUNTIME_URL") == "RUNTIME_URL_ERROR", "SELFTEST")
    require(reason_code(urllib.error.HTTPError("https://example.invalid/" + sensitive, 401, sensitive, None, None), "NEON_BRANCH") == "NEON_BRANCH_HTTP_401", "SELFTEST")
    require(reason_code(urllib.error.URLError(sensitive), "NEON_ENDPOINT") == "NEON_ENDPOINT_TRANSPORT", "SELFTEST")
    require(reason_code(PreflightBlocked("URL_REJECTED"), "RUNTIME_URL") == "URL_REJECTED", "SELFTEST")
    print("PASS_P2_DIRECT_RUNTIME_BINDING_SYNTHETIC")

if __name__ == "__main__":
    try:
        require(len(sys.argv) == 2 and sys.argv[1] in ("selftest", "probe"), "INVALID_MODE")
        (selftest if sys.argv[1] == "selftest" else run)()
    except Exception as error:
        print("BLOCKED_P2_RUNTIME_PREFLIGHT " + reason_code(error, "PREFLIGHT"), file=sys.stderr)
        sys.exit(1)
