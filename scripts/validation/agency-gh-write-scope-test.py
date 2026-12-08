#!/usr/bin/env python3
"""Fail if GitHub custody writes can escape the repository whose policy was validated."""
import pathlib
import re
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "scripts" / "admin" / "agency-b2-environments.sh"


class GitHubWriteScopeTest(unittest.TestCase):
    def test_every_secret_or_variable_write_is_repository_scoped(self):
        source = SCRIPT.read_text(encoding="utf-8")
        write_lines = [
            line.strip()
            for line in source.splitlines()
            if re.search(r"\bgh\s+(?:secret|variable)\s+set\b", line)
        ]

        self.assertEqual(len(write_lines), 2, write_lines)
        for line in write_lines:
            self.assertIn('--repo "$REPO"', line, line)

        self.assertIn(
            'setvar(){ gh variable set "$2" --repo "$REPO" --env "$1" --body "$3" >/dev/null; }',
            source,
        )
        self.assertRegex(
            source,
            r"""(?m)^\s*printf '%s' "\$value" \| gh secret set "\$name" --repo "\$REPO" --env "\$env" >/dev/null \|\| die SECRET_WRITE$""",
        )


if __name__ == "__main__":
    unittest.main()
