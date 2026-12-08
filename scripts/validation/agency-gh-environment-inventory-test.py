#!/usr/bin/env python3
"""Regression test: GitHub environment inventory must never request variable values."""
import os
import pathlib
import subprocess
import tempfile
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "scripts" / "listar_gh_environments.sh"


class InventorySafetyTest(unittest.TestCase):
    def test_inventory_omits_values_and_lists_all_scopes(self):
        with tempfile.TemporaryDirectory() as tmp:
            temp = pathlib.Path(tmp)
            fake_bin = temp / "bin"
            fake_bin.mkdir()
            log = temp / "gh-calls.log"
            gh = fake_bin / "gh"
            gh.write_text(
                """#!/usr/bin/env bash
set -euo pipefail
printf '%s\\n' "$*" >> "$GH_CALL_LOG"
case "$1 $2" in
  "auth status") exit 0 ;;
  "api --paginate")
    printf 'AGENCY-Backup-Custody\\nAGENCY-B2-Readback\\n'
    ;;
  "variable list")
    printf 'APP_BASE_URL\\t2026-12-07T00:00:00Z\\n'
    ;;
  "secret list")
    printf 'AUTH0_SECRET\\t2026-12-07T00:00:00Z\\n'
    ;;
  *)
    echo "UNEXPECTED_GH_COMMAND" >&2
    exit 90
    ;;
esac
""",
                encoding="utf-8",
            )
            gh.chmod(0o755)
            env = os.environ.copy()
            env["PATH"] = str(fake_bin) + os.pathsep + env.get("PATH", "")
            env["GH_CALL_LOG"] = str(log)
            result = subprocess.run(
                ["bash", str(SCRIPT)],
                check=False,
                capture_output=True,
                text=True,
                env=env,
                timeout=20,
            )

            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertIn("AGENCY-Backup-Custody", result.stdout)
            self.assertIn("AGENCY-B2-Readback", result.stdout)
            self.assertIn("APP_BASE_URL", result.stdout)
            self.assertIn("AUTH0_SECRET", result.stdout)
            self.assertNotIn("SYNTHETIC_SECRET_VALUE", result.stdout)

            calls = log.read_text(encoding="utf-8").splitlines()
            variable_calls = [line for line in calls if line.startswith("variable list ")]
            secret_calls = [line for line in calls if line.startswith("secret list ")]
            self.assertEqual(len(variable_calls), 3)
            self.assertEqual(len(secret_calls), 3)
            for line in variable_calls + secret_calls:
                self.assertIn("--json name,updatedAt", line)
                self.assertNotIn("--json name,value", line)


if __name__ == "__main__":
    unittest.main()
