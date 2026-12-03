#!/usr/bin/env python3
"""Read-only Neon connection/lock preflight; not the financial concurrency gate."""
import os
import re
import secrets
import selectors
import subprocess
import sys
import time
import urllib.parse
import uuid

HOST = "ep-mute-lab-b6pm6iwg.c-2.sa-east-1.aws.neon.tech"
DB = "agenciador_db"
USER = "agenciador_concurrency_login"

class ProbeError(ValueError):
    """Contains only a fixed diagnostic code supplied by this executor."""


def require(ok, code):
    if not ok:
        raise ProbeError(code)

def config(url):
    try:
        p = urllib.parse.urlsplit(url)
        port = p.port
        q = urllib.parse.parse_qs(p.query, strict_parsing=True, keep_blank_values=True)
    except ValueError:
        raise ProbeError("DATABASE_BINDING_REJECTED") from None
    require(p.scheme in ("postgres", "postgresql") and p.hostname == HOST
            and port in (None, 5432) and p.path == "/" + DB
            and urllib.parse.unquote(p.username or "") == USER
            and bool(p.password) and not p.fragment
            and q == {"sslmode": ["verify-full"], "channel_binding": ["require"]},
            "DATABASE_BINDING_REJECTED")
    return {"PGHOST": HOST, "PGPORT": "5432", "PGDATABASE": DB,
            "PGUSER": USER, "PGPASSWORD": urllib.parse.unquote(p.password),
            "PGSSLMODE": "verify-full", "PGSSLROOTCERT": "system",
            "PGCHANNELBINDING": "require", "PGGSSENCMODE": "disable",
            "PGSSLMINPROTOCOLVERSION": "TLSv1.2", "PGCONNECT_TIMEOUT": "15"}

PSQL = ["psql", "-XqAt", "-v", "ON_ERROR_STOP=1"]


class PsqlClient:
    def __init__(self, command, env=None):
        self.buf = b""
        self.proc = subprocess.Popen(command, env=env, stdin=subprocess.PIPE,
                                     stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)

    def send(self, sql):
        try:
            self.proc.stdin.write((sql + "\n").encode())
            self.proc.stdin.flush()
        except BrokenPipeError:
            raise ProbeError("PSQL_EXITED") from None
    def line(self, timeout=25):
        deadline = time.monotonic() + timeout
        with selectors.DefaultSelector() as sel:
            sel.register(self.proc.stdout, selectors.EVENT_READ)
            while b"\n" not in self.buf:
                remaining = deadline - time.monotonic()
                require(remaining > 0 and sel.select(remaining), "PSQL_TIMEOUT")
                chunk = os.read(self.proc.stdout.fileno(), 4096)
                require(bool(chunk), "PSQL_EXITED")
                self.buf += chunk
                require(len(self.buf) < 65536, "PSQL_OUTPUT_LIMIT")
        row, self.buf = self.buf.split(b"\n", 1)
        return row.decode("ascii")
    def query(self, sql):
        self.send(sql)
        return self.line()
    def close(self):
        try:
            if self.proc.poll() is None:
                self.send("ROLLBACK;\n\\q")
                self.proc.wait(timeout=8)
        except (ProbeError, OSError, subprocess.TimeoutExpired):
            pass
        finally:
            if self.proc.poll() is None:
                self.proc.kill()
                self.proc.wait(timeout=5)
            try:
                self.proc.stdin.close()
            except BrokenPipeError:
                pass
            self.proc.stdout.close()


class Session(PsqlClient):
    def __init__(self, image, cfg):
        self.name = "agency-neon-probe-" + uuid.uuid4().hex
        env_flags = [arg for key in cfg for arg in ("-e", key)]
        super().__init__(["docker", "run", "--pull=never", "--rm", "-i", "--name",
                          self.name, *env_flags, image, *PSQL], env={**os.environ, **cfg})

    def close(self):
        try:
            super().close()
        finally:
            subprocess.run(["docker", "rm", "-f", self.name], stdout=subprocess.DEVNULL,
                           stderr=subprocess.DEVNULL, timeout=15)
            result = subprocess.run(["docker", "ps", "-aq", "--filter", "name=^/"+self.name+"$"],
                                    capture_output=True, timeout=15)
            require(result.returncode == 0 and not result.stdout.strip(), "CLIENT_CONTAINER_RESIDUE")

# Client TLS is enforced in libpq. pg_stat_ssl describes PostgreSQL's backend hop.
GUARD = """SELECT pg_backend_pid(),
 current_user='agenciador_concurrency_login' AND session_user=current_user,
 current_database()='agenciador_db' AND current_setting('server_version_num')::int/10000=19,
 current_setting('transaction_read_only')::boolean,
 NOT (SELECT rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication
      FROM pg_roles WHERE rolname=current_user),
 NOT EXISTS (SELECT 1 FROM pg_auth_members WHERE member=(SELECT oid FROM pg_roles WHERE rolname=current_user)),
 NOT has_schema_privilege(current_user,to_regnamespace('agency')::oid,'USAGE');"""


def session_pid(client):
    row = client.query(GUARD).split("|")
    require(len(row) == 7 and row[0].isascii() and row[0].isdecimal(), "INVALID_SESSION_ROW")
    checks = ("SESSION_IDENTITY_REJECTED", "DATABASE_OR_VERSION_REJECTED",
              "READ_ONLY_REJECTED", "ROLE_PRIVILEGES_REJECTED", "ROLE_MEMBERSHIP_REJECTED",
              "SCHEMA_ACCESS_OR_BINDING_REJECTED")
    for value, code in zip(row[1:], checks):
        require(value == "t", code)
    return row[0]

def exercise_clients(a, b):
    for client in (a, b):
        client.send("SET statement_timeout='20s'; SET lock_timeout='15s'; BEGIN READ ONLY;")
    pa, pb = session_pid(a), session_pid(b)
    require(pa != pb, "BACKEND_PIDS_NOT_DISTINCT")
    key1, key2 = secrets.randbelow(2**31), secrets.randbelow(2**31)
    lock = f"{key1},{key2}"
    require(a.query(f"SELECT pg_try_advisory_xact_lock({lock});") == "t", "PROBE_KEY_COLLISION")
    require(b.query(f"SELECT pg_try_advisory_xact_lock({lock});") == "f", "LOCK_NOT_EXCLUSIVE")
    b.send(f"SELECT pg_advisory_xact_lock({lock}); SELECT 'ACQUIRED';")
    blocked = False
    for _ in range(25):
        if a.query(f"SELECT {pa}=ANY(pg_blocking_pids({pb}));") == "t":
            blocked = True
            break
        time.sleep(.2)
    require(blocked, "BLOCKING_NOT_OBSERVED")
    a.send("ROLLBACK;")
    require(b.line() == "" and b.line() == "ACQUIRED", "LOCK_HANDOFF_FAILED")
    require(b.query("ROLLBACK; SELECT 'ROLLED_BACK';") == "ROLLED_BACK", "ROLLBACK_UNCONFIRMED")
    require(a.query(f"SELECT count(*) FROM pg_locks WHERE locktype='advisory' AND classid={key1}::oid AND objid={key2}::oid AND objsubid=2;") == "0",
            "LOCK_RESIDUE")
    return pa, pb


def run():
    require(os.environ.get("GITHUB_REPOSITORY") == "alexoaraujo/sistema-agenciador"
            and os.environ.get("GITHUB_EVENT_NAME") == "workflow_dispatch"
            and os.environ.get("GITHUB_REF") == "refs/heads/main"
            and re.fullmatch("[a-f0-9]{40}", os.environ.get("GITHUB_SHA", ""))
            and os.environ.get("APPROVED_SHA") == os.environ.get("GITHUB_SHA"), "CONTEXT_REJECTED")
    cfg = config(os.environ.get("AGENCY_NEON_CONCURRENCY_DATABASE_URL", ""))
    image = os.environ["AGENCY_PG_IMAGE_ID"]
    require(re.fullmatch("sha256:[a-f0-9]{64}", image), "INVALID_IMAGE")
    inspected = subprocess.check_output(["docker","image","inspect","--format",
                                          "{{.Id}} {{.Os}}/{{.Architecture}}",image], timeout=15)
    require(inspected.decode().strip() == image+" linux/amd64", "IMAGE_MISMATCH")
    sessions = []
    try:
        for _ in range(2):
            sessions.append(Session(image, cfg))
        pa, pb = exercise_clients(*sessions)
    finally:
        failures = []
        for s in sessions:
            try:
                s.close()
            except Exception:
                failures.append(s.name)
        require(not failures, "CLIENT_CLEANUP_FAILED")
    print("PASS_NEON_PG19_DISTINCT_PIDS_TLS_LOCK_HANDOFF_NO_RESIDUE", pa, pb)

def selftest():
    good = f"postgresql://{USER}:synthetic@{HOST}/{DB}?sslmode=verify-full&channel_binding=require"
    cfg = config(good)
    require((cfg["PGSSLMODE"], cfg["PGSSLROOTCERT"], cfg["PGCHANNELBINDING"],
             cfg["PGGSSENCMODE"], cfg["PGSSLMINPROTOCOLVERSION"]) ==
            ("verify-full", "system", "require", "disable", "TLSv1.2"), "SELFTEST")
    for bad in (good.replace(HOST, "example.invalid"), good.replace(USER, "agenciador_owner"),
                good.replace("verify-full", "require"), good.replace("channel_binding=require", "channel_binding=disable"),
                good.replace("&channel_binding=require", ""), good+"&sslmode=verify-full",
                good+"&options=x", good.replace(HOST, HOST.replace(".c-2","-pooler.c-2"))):
        try:
            config(bad)
        except ValueError:
            continue
        raise ValueError("UNSAFE_BINDING_ACCEPTED")
    print("PASS_NEON_CONCURRENCY_BINDING_SYNTHETIC")

if __name__ == "__main__":
    try:
        require(len(sys.argv)==2 and sys.argv[1] in ("selftest","probe"), "MODE_REJECTED")
        (selftest if sys.argv[1]=="selftest" else run)()
    except ProbeError as exc:
        print("NEON_CONCURRENCY_FAILED", exc.args[0], file=sys.stderr)
        sys.exit(1)
    except Exception:
        # Do not print libpq messages, connection URLs, or secret-derived strings.
        print("NEON_CONCURRENCY_FAILED", file=sys.stderr)
        sys.exit(1)
