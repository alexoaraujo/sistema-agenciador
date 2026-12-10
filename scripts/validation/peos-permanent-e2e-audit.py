#!/usr/bin/env python3
"""Leitor de auditoria PG19 restrito. Sem CLI live. Não imprime registros ou credenciais."""
import importlib.util
import json
import os
import pathlib
import re
import subprocess
import tempfile
import urllib.parse
import uuid

spec = importlib.util.spec_from_file_location("pg19", pathlib.Path(__file__).with_name("peos-permanent-preview-pg19.py"))
pg = importlib.util.module_from_spec(spec)
spec.loader.exec_module(pg)
HOST = pg.HOST
LOGIN = "agenciador_audit_login"
ROLE = "agenciador_audit_reader"
RESOURCES = {"companies", "drivers", "vehicles", "loads", "freights"}
UUID = re.compile(r"[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}")
DOCKER = ["/usr/bin/docker", "--host", "unix:///var/run/docker.sock"]


def need(ok):
    if not ok:
        raise ValueError("AUDIT_REJECTED")


def config(url):
    try:
        need(isinstance(url, str) and len(url) <= 8192 and not re.search(r"[\x00-\x20\x7f\\#]", url))
        u = urllib.parse.urlsplit(url)
        raw = u.password or ""
        need(not re.search(r"%(?![a-fA-F0-9]{2})", raw))
        password = urllib.parse.unquote(raw, errors="strict")
        q = urllib.parse.parse_qsl(u.query, strict_parsing=True, keep_blank_values=True, errors="strict")
        need(u.scheme in ("postgres", "postgresql") and u.hostname == HOST and u.port is None
             and u.netloc.endswith("@" + HOST) and u.username == LOGIN and u.path == "/agenciador"
             and password and not re.search(r"[\x00-\x1f\x7f]", password)
             and len(q) == 2 and dict(q) == {"sslmode": "verify-full", "channel_binding": "require"})
        return {"PGHOST": HOST, "PGPORT": "5432", "PGDATABASE": "agenciador", "PGUSER": LOGIN,
                "PGPASSWORD": password, "PGSSLMODE": "verify-full", "PGSSLROOTCERT": "system",
                "PGCHANNELBINDING": "require", "PGGSSENCMODE": "disable", "PGSSLMINPROTOCOLVERSION": "TLSv1.2",
                "PGCONNECT_TIMEOUT": "15", "PGOPTIONS": "-c default_transaction_read_only=on"}
    except Exception:
        raise ValueError("HOLD_AUDIT_CONNECTION") from None


def query(ids):
    need(isinstance(ids, dict) and set(ids) == RESOURCES and
         all(isinstance(v, str) and UUID.fullmatch(v) for v in ids.values()) and len(set(ids.values())) == 5)
    values = ",".join("'" + v + "'::uuid" for v in sorted(ids.values()))
    return r"""BEGIN READ ONLY;
SET LOCAL statement_timeout='15s';
SET LOCAL ROLE agenciador_audit_reader;
SELECT (
 session_user='agenciador_audit_login' AND current_user='agenciador_audit_reader'
 AND current_database()='agenciador' AND current_setting('transaction_read_only')::boolean
 AND current_setting('server_version_num')::int BETWEEN 190000 AND 199999
 AND (SELECT count(*)=2 AND coalesce(bool_and(
 NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole AND NOT rolcreatedb
 AND NOT rolreplication AND NOT rolinherit AND rolcanlogin=(rolname='agenciador_audit_login')
 ),false) FROM pg_roles WHERE rolname IN ('agenciador_audit_login','agenciador_audit_reader'))
 AND pg_has_role(session_user,current_user,'SET')
 AND NOT EXISTS (SELECT 1 FROM pg_auth_members WHERE member=(SELECT oid FROM pg_roles WHERE rolname=session_user) AND roleid<>(SELECT oid FROM pg_roles WHERE rolname=current_user))
 AND NOT EXISTS (SELECT 1 FROM pg_auth_members WHERE member=(SELECT oid FROM pg_roles WHERE rolname=current_user))
 AND NOT has_schema_privilege(current_user,'agency','CREATE')
 AND NOT has_schema_privilege(session_user,'agency','CREATE')
 AND has_schema_privilege(current_user,'agency','USAGE')
 AND (SELECT count(*)=10 AND coalesce(bool_and(
 c.relrowsecurity AND c.relforcerowsecurity AND pg_get_userbyid(c.relowner)='agenciador_owner'
 AND NOT has_table_privilege(current_user,c.oid,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
 AND NOT has_table_privilege(session_user,c.oid,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
 AND has_table_privilege(current_user,c.oid,'SELECT')=(c.relname IN ('audit_events','schema_migrations'))
 AND NOT has_table_privilege(session_user,c.oid,'SELECT')
 ),false) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='agency' AND c.relkind='r')
 AND (SELECT count(*)=1 AND coalesce(bool_and(policyname='audit_read' AND permissive='PERMISSIVE'
 AND roles=ARRAY['agenciador_audit_reader']::name[] AND cmd='SELECT' AND qual='true' AND with_check IS NULL),false)
 FROM pg_policies WHERE schemaname='agency' AND tablename='audit_events')
 AND NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname='agency' AND p.provolatile='v' AND
 (has_function_privilege(current_user,p.oid,'EXECUTE') OR has_function_privilege(session_user,p.oid,'EXECUTE')))
) AS audit_ok \gset
\if :audit_ok
SELECT 'AUDIT_GUARD_PASS';
SELECT coalesce(jsonb_agg(to_jsonb(v) ORDER BY v.id::bigint),'[]'::jsonb)
FROM (SELECT id::text AS id,entity_id::text AS entity_id,event_type,actor_subject,
 to_char(occurred_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS occurred_at
 FROM agency.audit_events WHERE entity_id IN (""" + values + r""") ORDER BY id LIMIT 18) v;
\else
SELECT 'AUDIT_GUARD_HOLD';
\endif
ROLLBACK;"""


def parse_output(stdout, ids):
    need(isinstance(stdout, bytes) and len(stdout) <= 65536)
    lines = stdout.decode("utf-8", errors="strict").splitlines()
    need(len(lines) == 2 and lines[0] == "AUDIT_GUARD_PASS")
    rows = json.loads(lines[1])
    need(isinstance(rows, list) and len(rows) == 17)
    need(all(isinstance(r, dict) and set(r) == {"id", "entity_id", "event_type", "actor_subject", "occurred_at"}
             and r["entity_id"] in ids.values() and isinstance(r["id"], str)
             and re.fullmatch(r"[1-9][0-9]{0,18}", r["id"]) and int(r["id"]) <= 9223372036854775807
             and all(isinstance(r[k], str) and 0 < len(r[k]) <= 512 for k in ("event_type", "actor_subject", "occurred_at"))
             for r in rows))
    need(len({r["id"] for r in rows}) == 17)
    return rows


def read_audit(image, url, ids, directory, run_id, attempt):
    """Somente componente interno. Requer imagem selada e guard externo."""
    try:
        need(isinstance(run_id, int) and 0 < run_id <= 9007199254740991
             and isinstance(attempt, int) and 0 < attempt <= 9007199254740991)
        root = pathlib.Path(directory)
        need(root.is_absolute() and root.resolve() == root and root.is_dir() and not root.is_symlink()
             and root.name == f"peos-permanent-e2e-private-{run_id}-{attempt}"
             and root.stat().st_uid == os.getuid() and root.stat().st_mode & 0o777 == 0o700)
        cfg, sql = config(url), query(ids)
        pg.image_check(image)
        with tempfile.TemporaryDirectory(prefix="audit-", dir=root) as temp:
            path = pathlib.Path(temp) / "libpq.env"
            pg.write_config(path, cfg)
            name = "peos-permanent-audit-" + uuid.uuid4().hex
            try:
                command = DOCKER + ["run", "--pull=never", "--rm", "-i", "--name", name,
                                    "--label", f"io.peos.permanent-e2e={run_id}-{attempt}",
                                    "--cap-drop=ALL", "--security-opt=no-new-privileges", "--env-file", str(path),
                                    image] + pg.PSQL
                proc = subprocess.run(command, input=sql.encode(), capture_output=True, timeout=45, env=pg.docker_env())
                need(proc.returncode == 0)
                return parse_output(proc.stdout, ids)
            finally:
                pg.remove_container(name)
    except Exception:
        raise ValueError("HOLD_PERMANENT_AUDIT_READ") from None


if __name__ == "__main__":
    raise SystemExit("HOLD_PERMANENT_AUDIT_NO_EXECUTOR")
