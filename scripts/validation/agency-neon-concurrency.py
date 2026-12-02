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

def require(ok, code):
    if not ok:
        raise ValueError(code)

def config(url):
    p = urllib.parse.urlsplit(url)
    q = urllib.parse.parse_qs(p.query, strict_parsing=True, keep_blank_values=True)
    require(p.scheme in ("postgres", "postgresql") and p.hostname == HOST
            and p.port in (None, 5432) and p.path == "/" + DB
            and urllib.parse.unquote(p.username or "") == USER
            and bool(p.password) and not p.fragment
            and q == {"sslmode": ["verify-full"], "channel_binding": ["require"]},
            "DATABASE_BINDING_REJECTED")
    return {"PGHOST": HOST, "PGPORT": "5432", "PGDATABASE": DB,
            "PGUSER": USER, "PGPASSWORD": urllib.parse.unquote(p.password),
            "PGSSLMODE": "verify-full", "PGSSLROOTCERT": "system",
            "PGCHANNELBINDING": "require", "PGCONNECT_TIMEOUT": "15"}

class Session:
    def __init__(self, image, cfg):
        self.name = "agency-neon-probe-" + uuid.uuid4().hex
        self.buf = b""
        self.proc = subprocess.Popen(
            ["docker", "run", "--pull=never", "--rm", "-i", "--name", self.name,
             *sum((["-e", k] for k in cfg), []), image,
             "psql", "-XqAt", "-v", "ON_ERROR_STOP=1"],
            env={**os.environ, **cfg}, stdin=subprocess.PIPE,
            stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    def send(self, sql):
        self.proc.stdin.write((sql + "\n").encode())
        self.proc.stdin.flush()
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
        except (BrokenPipeError, OSError, subprocess.TimeoutExpired):
            pass
        finally:
            if self.proc.poll() is None:
                self.proc.kill()
                self.proc.wait(timeout=5)
            subprocess.run(["docker", "rm", "-f", self.name], stdout=subprocess.DEVNULL,
                           stderr=subprocess.DEVNULL, timeout=15)
            result = subprocess.run(["docker", "ps", "-aq", "--filter", "name=^/"+self.name+"$"],
                                    capture_output=True, timeout=15)
            require(result.returncode == 0 and not result.stdout.strip(), "CLIENT_CONTAINER_RESIDUE")

GUARD = """SELECT pg_backend_pid()::text || '|' ||
(current_user='agenciador_concurrency_login' AND session_user=current_user
 AND current_database()='agenciador_db' AND current_setting('server_version_num')::int/10000=19
 AND coalesce((SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()),false)
 AND NOT (SELECT rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication
 FROM pg_roles WHERE rolname=current_user)
 AND NOT EXISTS (SELECT 1 FROM pg_auth_members WHERE member=(SELECT oid FROM pg_roles WHERE rolname=current_user))
 AND NOT has_schema_privilege(current_user,'agency','USAGE'))::text;"""

def run():
    require(os.environ.get("GITHUB_REPOSITORY") == "alexoaraujo/sistema-agenciador"
            and os.environ.get("GITHUB_EVENT_NAME") == "workflow_dispatch"
            and os.environ.get("GITHUB_REF") == "refs/heads/main"
            and re.fullmatch("[a-f0-9]{40}", os.environ.get("GITHUB_SHA", ""))
            and os.environ.get("APPROVED_SHA") == os.environ.get("GITHUB_SHA"), "CONTEXT_REJECTED")
    cfg = config(os.environ["AGENCY_NEON_CONCURRENCY_DATABASE_URL"])
    image = os.environ["AGENCY_PG_IMAGE_ID"]
    require(re.fullmatch("sha256:[a-f0-9]{64}", image), "INVALID_IMAGE")
    inspected = subprocess.check_output(["docker","image","inspect","--format",
                                          "{{.Id}} {{.Os}}/{{.Architecture}}",image], timeout=15)
    require(inspected.decode().strip() == image+" linux/amd64", "IMAGE_MISMATCH")
    key1, key2 = secrets.randbelow(2**31), secrets.randbelow(2**31)
    lock = f"{key1},{key2}"
    sessions = []
    try:
        for _ in range(2):
            s = Session(image, cfg)
            sessions.append(s)
            s.send("SET statement_timeout='20s'; SET lock_timeout='15s'; BEGIN READ ONLY;")
        a,b = sessions
        pa,ga = a.query(GUARD).split("|")
        pb,gb = b.query(GUARD).split("|")
        require(ga == gb == "true" and pa.isdecimal() and pb.isdecimal() and pa != pb,
                "SESSION_GUARD_OR_PID_REJECTED")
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
    require(config(good)["PGSSLROOTCERT"]=="system", "SELFTEST")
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
    except Exception:
        # Do not print libpq messages, connection URLs, or secret-derived strings.
        print("NEON_CONCURRENCY_FAILED", file=sys.stderr)
        sys.exit(1)
