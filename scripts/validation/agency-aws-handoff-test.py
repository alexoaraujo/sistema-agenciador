import os
from pathlib import Path
import runpy
import tempfile
import unittest
from unittest.mock import patch

api = runpy.run_path(str(Path(__file__).with_name("agency-aws-handoff.py")))


class Transfer(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        env = patch.dict(os.environ, {
            "GITHUB_SHA": "a" * 40, "GITHUB_REPOSITORY": "synthetic/project",
            "GITHUB_RUN_ID": "1", "GITHUB_RUN_ATTEMPT": "1",
        }, clear=True)
        env.start()
        self.addCleanup(env.stop)
        self.image = "sha256:" + "b" * 64
        self.archive = self.root / "aws.tar"
        self.archive.write_bytes(b"synthetic")
        api["main"]("seal", self.root, self.image)
        self.digest = api["digest"](self.root / "manifest.json")

    def verify(self):
        return api["verify"](self.root, self.digest)

    def test_exact_and_recovery(self):
        self.assertEqual(self.verify(), self.image)
        for key in api["context"]():
            with patch.dict(os.environ, {key: "different"}), self.assertRaises(ValueError):
                self.verify()
        self.assertEqual(self.verify(), self.image)

    def test_tampering(self):
        self.archive.write_bytes(b"changed")
        with self.assertRaises(ValueError):
            self.verify()
        self.archive.write_bytes(b"synthetic")
        with self.assertRaises(ValueError):
            api["verify"](self.root, "0" * 64)
        (self.root / "extra").touch()
        with self.assertRaises(ValueError):
            self.verify()

    def test_link_and_mutable_tag(self):
        with self.assertRaises(ValueError):
            api["manifest"](self.root, "latest")
        self.archive.unlink()
        self.archive.symlink_to("manifest.json")
        with self.assertRaises(ValueError):
            self.verify()


if __name__ == "__main__":
    unittest.main()
