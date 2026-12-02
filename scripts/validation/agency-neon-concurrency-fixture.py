"""Exercise the protected lock protocol inside the isolated PG19 smoke container."""
from contextlib import ExitStack
from pathlib import Path
import re
import runpy
import subprocess
import sys

probe = runpy.run_path(str(Path(__file__).with_name("agency-neon-concurrency.py")))


def run(container):
    if not re.fullmatch(r"agency-candidate-smoke-[0-9a-f]{32}", container):
        raise ValueError("Invalid smoke container")
    network = subprocess.check_output(["docker", "inspect", "--format",
                                       "{{.HostConfig.NetworkMode}}", container], text=True)
    if network.strip() != "none":
        raise ValueError("Fixture requires an isolated container")
    psql = ["docker", "exec", "-i", container, *probe["PSQL"]]
    subprocess.run([*psql, "-U", "postgres", "-d", "postgres"], text=True, check=True,
                   input="CREATE ROLE agenciador_concurrency_login LOGIN NOINHERIT;\n"
                         "CREATE DATABASE agenciador_db;\n")
    admin = [*psql, "-U", "postgres", "-d", "agenciador_db"]
    subprocess.run(admin, input=b"CREATE SCHEMA agency;\n", check=True)
    with ExitStack() as stack:
        clients = []
        for _ in range(2):
            client = probe["PsqlClient"]([*psql, "-U", probe["USER"], "-d", probe["DB"]])
            stack.callback(client.close)
            clients.append(client)
        pa, pb = probe["exercise_clients"](*clients)
        subprocess.run(admin, input=b"GRANT USAGE ON SCHEMA agency TO agenciador_concurrency_login;\n",
                       check=True)
        clients[0].send("BEGIN READ ONLY;")
        try:
            probe["session_pid"](clients[0])
        except probe["ProbeError"] as error:
            if error.args != ("SCHEMA_ACCESS_OR_BINDING_REJECTED",):
                raise
        else:
            raise AssertionError("Unexpected schema access was accepted")
    print("PASS_ISOLATED_PG19_LOCK_HANDOFF_ROLLBACK_AND_PRIVILEGE_GUARD", pa, pb)


if __name__ == "__main__":
    run(sys.argv[1])
