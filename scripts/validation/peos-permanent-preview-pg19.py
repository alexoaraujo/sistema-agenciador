#!/usr/bin/env python3
"""Componentes do cliente PG19 permanente. Sem CLI live ou autorização operacional."""
import importlib.util
import json
import os
import pathlib
import re
import secrets
import subprocess
import sys
import tempfile
import time
import urllib.parse
import uuid
from contextlib import ExitStack

HOST = "ep-old-recipe-b6ejcurh.c-2.sa-east-1.aws.neon.tech"
DATABASE = "agenciador"
ROLES = {"runtime": "agenciador_runtime_login", "concurrency": "agenciador_runtime_login"}
DOCKER = ["docker", "--host", "unix:///var/run/docker.sock"]
PSQL = ["psql", "-XqAt", "-w", "-v", "ON_ERROR_STOP=1"]


class ProbeBlocked(ValueError):
    pass


def require(ok, code):
    if not ok:
        raise ProbeBlocked(code)


def load_reviewed(name, filename):
    spec = importlib.util.spec_from_file_location(name, pathlib.Path(__file__).with_name(filename))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


# Reuso exclusivamente de constantes e do cliente de I/O; não modificar globals legados.
_runtime = load_reviewed("permanent_reviewed_runtime", "agency-p2-runtime.py")
_io = load_reviewed("permanent_reviewed_io", "agency-neon-concurrency.py")


def connection_config(purpose, url):
    try:
        require(purpose in ROLES and isinstance(url, str) and url == url.strip()
                and not re.search(r"[\x00-\x20\x7f\\#]", url), "CONNECTION_REJECTED")
        u = urllib.parse.urlsplit(url)
        authority = url.split("://", 1)[1].split("/", 1)[0]
        raw_password = u.password or ""
        require(not re.search(r"%(?![0-9a-fA-F]{2})", raw_password), "CONNECTION_REJECTED")
        password = urllib.parse.unquote(raw_password, errors="strict")
        q = urllib.parse.parse_qsl(u.query, strict_parsing=True, keep_blank_values=True,
                                   encoding="utf-8", errors="strict")
        require(u.scheme in ("postgres", "postgresql") and authority.endswith("@" + HOST)
                and u.hostname == HOST and u.port is None and u.username == ROLES[purpose]
                and u.path == "/" + DATABASE and bool(password)
                and not re.search(r"[\x00-\x1f\x7f]", password)
                and len(q) == 2 and dict(q) == {"sslmode": "verify-full", "channel_binding": "require"},
                "CONNECTION_REJECTED")
    except Exception:
        raise ProbeBlocked("CONNECTION_REJECTED") from None
    return {"PGHOST": HOST, "PGPORT": "5432", "PGDATABASE": DATABASE,
            "PGUSER": ROLES[purpose], "PGPASSWORD": password, "PGSSLMODE": "verify-full",
            "PGSSLROOTCERT": "system", "PGCHANNELBINDING": "require", "PGGSSENCMODE": "disable",
            "PGSSLMINPROTOCOLVERSION": "TLSv1.2", "PGCONNECT_TIMEOUT": "15",
            "PGOPTIONS": "-c default_transaction_read_only=on"}


def runtime_query():
    expected = json.dumps(_runtime.manifest_contract(), sort_keys=True, separators=(",", ":"))
    RUNTIME_POLICY_QUERY = _runtime.RUNTIME_POLICY_QUERY
    return f"""BEGIN READ ONLY;
SET LOCAL statement_timeout='15s';
SET LOCAL ROLE agenciador_runtime;
SELECT
 session_user='agenciador_runtime_login'
 AND current_user='agenciador_runtime'
 AND current_database()='agenciador'
 AND current_setting('transaction_read_only')::boolean
 AND NOT has_schema_privilege(current_user,'agency','CREATE')
 AND NOT EXISTS (SELECT 1 FROM pg_auth_members WHERE member=(SELECT oid FROM pg_roles WHERE rolname=session_user) AND roleid<>(SELECT oid FROM pg_roles WHERE rolname='agenciador_runtime'))
 AND NOT EXISTS (SELECT 1 FROM pg_auth_members WHERE member=(SELECT oid FROM pg_roles WHERE rolname=current_user))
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


CONCURRENCY_GUARD = """SELECT pg_backend_pid(),
 current_user='agenciador_runtime_login' AND session_user=current_user,
 current_database()='agenciador' AND current_setting('server_version_num')::int/10000=19,
 current_setting('transaction_read_only')::boolean,
 NOT (SELECT rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication OR rolinherit
      FROM pg_roles WHERE rolname=current_user),
 (SELECT count(*)=1 AND coalesce(bool_and(
      roleid=(SELECT oid FROM pg_roles WHERE rolname='agenciador_runtime')
      AND NOT admin_option AND NOT inherit_option AND set_option
     ),false)
  FROM pg_auth_members WHERE member=(SELECT oid FROM pg_roles WHERE rolname=current_user)),
 to_regnamespace('agency') IS NOT NULL
 AND NOT has_schema_privilege(current_user,to_regnamespace('agency')::oid,'USAGE')
 AND NOT has_schema_privilege(current_user,to_regnamespace('agency')::oid,'CREATE');"""


def session_pid(client):
    parts = client.query(CONCURRENCY_GUARD).split("|")
    require(len(parts) == 7 and re.fullmatch(r"[1-9][0-9]{0,9}", parts[0])
            and int(parts[0]) <= 2147483647 and all(v == "t" for v in parts[1:]),
            "CONCURRENCY_SESSION_REJECTED")
    return int(parts[0])


def exercise_clients(a, b):
    """Locks transacionais aleatórios: nunca DML, DDL ou lock de sessão."""
    for c in (a, b):
        c.send("SET statement_timeout='20s'; SET lock_timeout='15s'; BEGIN READ ONLY;")
    pa, pb = session_pid(a), session_pid(b)
    require(pa != pb, "BACKENDS_NOT_DISTINCT")
    k1, k2 = secrets.randbelow(2**31), secrets.randbelow(2**31)
    lock = f"{k1},{k2}"
    require(a.query(f"SELECT pg_try_advisory_xact_lock({lock});") == "t", "LOCK_COLLISION")
    require(b.query(f"SELECT pg_try_advisory_xact_lock({lock});") == "f", "LOCK_NOT_EXCLUSIVE")
    b.send(f"SELECT pg_advisory_xact_lock({lock}); SELECT 'ACQUIRED';")
    for _ in range(25):
        if a.query(f"SELECT {pa}=ANY(pg_blocking_pids({pb}));") == "t":
            break
        time.sleep(.2)
    else:
        raise ProbeBlocked("BLOCKING_NOT_OBSERVED")
    require(a.query("ROLLBACK; SELECT 'ROLLED_BACK';") == "ROLLED_BACK", "ROLLBACK_UNCONFIRMED")
    require(b.line() == "" and b.line() == "ACQUIRED", "LOCK_HANDOFF_FAILED")
    require(b.query("ROLLBACK; SELECT 'ROLLED_BACK';") == "ROLLED_BACK", "ROLLBACK_UNCONFIRMED")
    require(a.query(f"SELECT count(*) FROM pg_locks WHERE locktype='advisory' AND classid={k1}::oid AND objid={k2}::oid AND objsubid=2;") == "0", "LOCK_RESIDUE")
    return {"result": "PERMANENT_ADVISORY_LOCK_CHECK_ONLY", "operationalAdmission": "NOT_ATTESTED"}


def docker_env():
    # Não herdar secrets, PG*, DOCKER_HOST/CONTEXT ou configurações de proxy.
    return {"PATH": "/usr/local/bin:/usr/bin:/bin", "HOME": "/nonexistent", "LANG": "C"}


def image_check(image):
    require(isinstance(image, str) and re.fullmatch(r"sha256:[0-9a-f]{64}", image), "IMAGE_REJECTED")
    result = subprocess.run(DOCKER + ["image", "inspect", "--format", "{{.Id}} {{.Os}}/{{.Architecture}}", image],
                            capture_output=True, timeout=15, env=docker_env())
    require(result.returncode == 0 and result.stdout.strip() == (image + " linux/amd64").encode(), "IMAGE_REJECTED")


def write_config(path, cfg):
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as stream:
        for key, value in cfg.items():
            require(re.fullmatch(r"PG[A-Z0-9_]+", key) and not re.search(r"[\x00-\x1f\x7f]", value), "CONFIG_REJECTED")
            stream.write(key + "=" + value + "\n")


def runner_scope():
    if "PEOS_PROBE_PRIVATE_DIR" not in os.environ:
        return "offline-test"
    run, attempt = os.environ.get("GITHUB_RUN_ID"), os.environ.get("GITHUB_RUN_ATTEMPT")
    require(all(isinstance(x, str) and re.fullmatch(r"[1-9][0-9]{0,15}", x) for x in (run, attempt)), "RUN_SCOPE_REJECTED")
    return run + "-" + attempt


def private_root():
    scope = runner_scope()
    if scope == "offline-test":
        return None
    root = pathlib.Path(os.environ["PEOS_PROBE_PRIVATE_DIR"])
    require(root.is_absolute() and root.resolve() == root
            and root.name == "peos-permanent-probe-private-" + scope
            and root.is_dir() and not root.is_symlink()
            and root.stat().st_uid == os.getuid()
            and root.stat().st_mode & 0o777 == 0o700, "PRIVATE_ROOT_REJECTED")
    return str(root)


def container_command(image, name, path):
    return DOCKER + ["run", "--pull=never", "--rm", "-i", "--name", name,
                     "--label", "io.peos.permanent-probe=" + runner_scope(),
                     "--cap-drop=ALL", "--security-opt=no-new-privileges",
                     "--env-file", str(path), image] + PSQL


def remove_container(name):
    subprocess.run(DOCKER + ["rm", "-f", name], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                   timeout=15, env=docker_env())
    remaining = subprocess.run(DOCKER + ["ps", "-aq", "--filter", "name=^/" + name + "$"],
                               capture_output=True, timeout=15, env=docker_env())
    require(remaining.returncode == 0 and not remaining.stdout.strip(), "CLIENT_CONTAINER_RESIDUE")


def runtime_catalog(image, url):
    """Componente interno: a futura integração deve validar autorização/readback antes e depois."""
    try:
        cfg = connection_config("runtime", url)
        image_check(image)
        with tempfile.TemporaryDirectory(prefix="peos-permanent-pg19-", dir=private_root()) as directory:
            path = pathlib.Path(directory) / "libpq.env"
            name = "peos-permanent-runtime-" + uuid.uuid4().hex
            write_config(path, cfg)
            try:
                proc = subprocess.run(container_command(image, name, path), input=runtime_query().encode(),
                                      capture_output=True, timeout=45, env=docker_env())
                require(proc.returncode == 0 and proc.stdout.strip() == b"t", "RUNTIME_CATALOG_REJECTED")
            finally:
                remove_container(name)
        require(not pathlib.Path(directory).exists(), "CLIENT_CONFIG_RESIDUE")
        return {"result": "PERMANENT_RUNTIME_CATALOG_CHECK_ONLY", "operationalAdmission": "NOT_ATTESTED"}
    except Exception:
        raise ProbeBlocked("HOLD_PERMANENT_RUNTIME_CATALOG") from None


def concurrency_check(image, url):
    """Componente interno sem CLI: duas conexões, rollback e limpeza em finally."""
    try:
        cfg = connection_config("concurrency", url)
        image_check(image)
        with tempfile.TemporaryDirectory(prefix="peos-permanent-lock-", dir=private_root()) as directory:
            path = pathlib.Path(directory) / "libpq.env"
            write_config(path, cfg)
            clients = []
            with ExitStack() as stack:
                for _ in range(2):
                    name = "peos-permanent-lock-" + uuid.uuid4().hex
                    # Registrar limpeza antes de iniciar o processo, inclusive falha parcial.
                    stack.callback(remove_container, name)
                    client = _io.PsqlClient(container_command(image, name, path), env=docker_env())
                    stack.callback(client.close)
                    clients.append(client)
                result = exercise_clients(*clients)
        require(not pathlib.Path(directory).exists(), "CLIENT_CONFIG_RESIDUE")
        return result
    except Exception:
        raise ProbeBlocked("HOLD_PERMANENT_CONCURRENCY") from None


if __name__ == "__main__":
    # Nenhum entrypoint live até revisão do controlador protegido.
    sys.exit("HOLD_PERMANENT_PG19_NO_EXECUTOR")
