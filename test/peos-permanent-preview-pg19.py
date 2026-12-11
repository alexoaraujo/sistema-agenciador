import importlib.util
import os
import pathlib
import re
import subprocess
import tempfile
import unittest
from unittest.mock import patch, MagicMock

path = pathlib.Path(__file__).resolve().parents[1] / "scripts/validation/peos-permanent-preview-pg19.py"
spec = importlib.util.spec_from_file_location("probe", path)
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
IMAGE = "sha256:" + "a" * 64

def url(purpose):
    return f"postgresql://{m.ROLES[purpose]}:synthetic@{m.HOST}/agenciador?sslmode=verify-full&channel_binding=require"

class Contract(unittest.TestCase):
    def test_config(self):
        for purpose in m.ROLES:
            cfg = m.connection_config(purpose, url(purpose))
            self.assertEqual(cfg["PGUSER"], m.ROLES[purpose])
            self.assertEqual(cfg["PGDATABASE"], "agenciador")
            self.assertEqual(cfg["PGSSLMODE"], "verify-full")
            self.assertEqual(cfg["PGCHANNELBINDING"], "require")
            self.assertEqual(cfg["PGOPTIONS"], "-c default_transaction_read_only=on")
            for bad in (url(purpose).replace(m.HOST, m.HOST+":5432"),
                        url(purpose).replace(m.HOST, "example.invalid"),
                        url(purpose).replace("/agenciador?", "/agenciador_db?"),
                        url(purpose).replace(m.ROLES[purpose], "agenciador_owner"),
                        url(purpose).replace("verify-full", "require"),
                        url(purpose).replace("channel_binding=require", "channel_binding=prefer"),
                        url(purpose)+"&sslmode=verify-full", url(purpose)+"&options=x",
                        url(purpose)+"#", url(purpose).replace("synthetic", "%0A"),
                        url(purpose).replace("synthetic", "%ZZ")):
                with self.subTest(bad=bad), self.assertRaisesRegex(m.ProbeBlocked, "^CONNECTION_REJECTED$"):
                    m.connection_config(purpose, bad)

    def test_sql_contract(self):
        q = m.runtime_query()
        for fragment in ("BEGIN READ ONLY", "ROLLBACK;", "current_database()='agenciador'",
                         "current_setting('transaction_read_only')", "relforcerowsecurity",
                         "has_table_privilege", "migration_history_matches", "pg_auth_members",
                         "runtime_read", "190000 AND 199999"):
            self.assertIn(fragment, q)
        self.assertNotIn("agenciador_db", q)
        self.assertNotRegex(q, r"(?m)^\s*(INSERT|UPDATE|DELETE|TRUNCATE|CREATE|ALTER|DROP|GRANT|REVOKE)\b")
        self.assertIn("current_database()='agenciador'", m.CONCURRENCY_GUARD)
        self.assertIn("current_user='agenciador_runtime_login'", m.CONCURRENCY_GUARD)
        self.assertIn("rolname='agenciador_runtime'", m.CONCURRENCY_GUARD)
        self.assertIn("NOT inherit_option AND set_option", m.CONCURRENCY_GUARD)
        self.assertIn("NOT has_schema_privilege", m.CONCURRENCY_GUARD)

    def test_no_cli_live(self):
        r = subprocess.run(["python3", str(path), "probe"], capture_output=True, timeout=10)
        self.assertNotEqual(r.returncode, 0)
        self.assertIn(b"HOLD_PERMANENT_PG19_NO_EXECUTOR", r.stderr)

    def test_private_config_and_isolated_docker(self):
        with tempfile.TemporaryDirectory() as d:
            file = pathlib.Path(d)/"libpq.env"
            m.write_config(file, m.connection_config("runtime", url("runtime")))
            self.assertEqual(file.stat().st_mode & 0o777, 0o600)
            with self.assertRaises(FileExistsError):
                m.write_config(file, {})
            cmd = m.container_command(IMAGE, "synthetic-container", file)
            self.assertIn("--pull=never", cmd)
            self.assertIn("--cap-drop=ALL", cmd)
            self.assertNotIn("synthetic@", " ".join(cmd))
            self.assertNotIn("PGPASSWORD", " ".join(cmd))
        with patch.dict(os.environ, {"PGPASSWORD":"bad","DOCKER_HOST":"bad","SECRET":"bad"}):
            self.assertEqual(set(m.docker_env()), {"PATH","HOME","LANG"})

    def test_image_rejects_tag_and_wrong_architecture(self):
        with patch.object(m.subprocess,"run") as run:
            with self.assertRaises(m.ProbeBlocked):
                m.image_check("postgres:latest")
            run.assert_not_called()
            run.return_value = subprocess.CompletedProcess([],0,(IMAGE+" linux/arm64").encode(),b"")
            with self.assertRaises(m.ProbeBlocked):
                m.image_check(IMAGE)

    def test_runtime_success_and_cleanup(self):
        paths=[]
        def fake_run(args, **kw):
            f=pathlib.Path(args[args.index("--env-file")+1])
            paths.append(f)
            self.assertTrue(f.exists())
            self.assertIn(b"BEGIN READ ONLY", kw["input"])
            return subprocess.CompletedProcess(args,0,b"t\n",b"")
        with patch.object(m,"image_check"), patch.object(m,"remove_container") as cleanup, patch.object(m.subprocess,"run",side_effect=fake_run):
            self.assertEqual(m.runtime_catalog(IMAGE,url("runtime"))["operationalAdmission"],"NOT_ATTESTED")
            cleanup.assert_called_once()
        self.assertTrue(all(not p.exists() for p in paths))

    def test_runtime_error_redacted_and_cleanup(self):
        with patch.object(m,"image_check"), patch.object(m,"remove_container") as cleanup, patch.object(m.subprocess,"run",side_effect=RuntimeError("synthetic-secret")):
            with self.assertRaisesRegex(m.ProbeBlocked,"^HOLD_PERMANENT_RUNTIME_CATALOG$"):
                m.runtime_catalog(IMAGE,url("runtime"))
            cleanup.assert_called_once()

    def test_runtime_false_or_residue_is_hold(self):
        with patch.object(m,"image_check"), patch.object(m,"remove_container"), patch.object(m.subprocess,"run",return_value=subprocess.CompletedProcess([],0,b"f",b"")):
            with self.assertRaisesRegex(m.ProbeBlocked,"^HOLD_PERMANENT_RUNTIME_CATALOG$"):
                m.runtime_catalog(IMAGE,url("runtime"))
        with patch.object(m,"image_check"), patch.object(m,"remove_container",side_effect=m.ProbeBlocked("CLIENT_CONTAINER_RESIDUE")), patch.object(m.subprocess,"run",return_value=subprocess.CompletedProcess([],0,b"t",b"")):
            with self.assertRaisesRegex(m.ProbeBlocked,"^HOLD_PERMANENT_RUNTIME_CATALOG$"):
                m.runtime_catalog(IMAGE,url("runtime"))

    def test_concurrency_sequence(self):
        a,b=MagicMock(),MagicMock()
        a.query.side_effect=["101|t|t|t|t|t|t","t","t","ROLLED_BACK","0"]
        b.query.side_effect=["102|t|t|t|t|t|t","f","ROLLED_BACK"]
        b.line.side_effect=["","ACQUIRED"]
        with patch.object(m.secrets,"randbelow",side_effect=[123,456]):
            self.assertEqual(m.exercise_clients(a,b)["operationalAdmission"],"NOT_ATTESTED")
        a.send.assert_called_once_with("SET statement_timeout='20s'; SET lock_timeout='15s'; BEGIN READ ONLY;")
        a.query.assert_any_call("SELECT pg_try_advisory_xact_lock(123,456);")
        b.send.assert_any_call("SELECT pg_advisory_xact_lock(123,456); SELECT 'ACQUIRED';")
        a.query.assert_any_call("SELECT 101=ANY(pg_blocking_pids(102));")
        a.query.assert_any_call("ROLLBACK; SELECT 'ROLLED_BACK';")

    def test_concurrency_rejects_same_pid_bad_guard_and_residue(self):
        for bad in ("101|t|t|t|t|t|t","102|t|t|t|f|t|t","102;DROP|t|t|t|t|t|t"):
            a,b=MagicMock(),MagicMock()
            a.query.return_value="101|t|t|t|t|t|t"
            b.query.return_value=bad
            with self.assertRaises(m.ProbeBlocked):
                m.exercise_clients(a,b)
        a,b=MagicMock(),MagicMock()
        a.query.side_effect=["101|t|t|t|t|t|t","t","t","ROLLED_BACK","1"]
        b.query.side_effect=["102|t|t|t|t|t|t","f","ROLLED_BACK"]
        b.line.side_effect=["","ACQUIRED"]
        with self.assertRaisesRegex(m.ProbeBlocked,"LOCK_RESIDUE"):
            m.exercise_clients(a,b)

    def test_partial_client_creation_cleans_both_containers(self):
        first=MagicMock()
        with patch.object(m,"image_check"), patch.object(m,"remove_container") as cleanup, patch.object(m._io,"PsqlClient",side_effect=[first,RuntimeError("synthetic-secret")]):
            with self.assertRaisesRegex(m.ProbeBlocked,"^HOLD_PERMANENT_CONCURRENCY$"):
                m.concurrency_check(IMAGE,url("concurrency"))
            first.close.assert_called_once()
            self.assertEqual(cleanup.call_count,2)

if __name__ == "__main__":
    unittest.main(verbosity=2)
