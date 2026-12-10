"""Transfer the scanned CLI by image ID. No registry fallback or mutable tag."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys


def require(ok):
    if not ok:
        raise ValueError("BLOCKED_AWS_HANDOFF")


def digest(path):
    require(path.is_file() and not path.is_symlink())
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def context():
    return {key: os.environ[key] for key in (
        "GITHUB_REPOSITORY", "GITHUB_SHA", "GITHUB_RUN_ID", "GITHUB_RUN_ATTEMPT"
    )}


def manifest(root, image):
    require(isinstance(image, str) and re.fullmatch(r"sha256:[0-9a-f]{64}", image))
    data = dict(context=context(), image=image, archive=digest(root / "aws.tar"))
    return json.dumps(data, sort_keys=True, separators=(",", ":")) + "\n"


def verify(root, expected):
    require(root.is_dir() and not root.is_symlink())
    require({p.name for p in root.iterdir()} == {"manifest.json", "aws.tar"})
    path = root / "manifest.json"
    require(path.stat().st_size <= 4096 and digest(path) == expected)
    image = json.loads(path.read_bytes())["image"]
    require(path.read_bytes() == manifest(root, image).encode())
    return image


def output(key, line):
    with open(os.environ[key], "a", encoding="utf-8") as stream:
        stream.write(line + "\n")


def main(mode, directory, *args):
    root = Path(directory)
    if mode == "seal":
        path = root / "manifest.json"
        with path.open("x", encoding="utf-8") as stream:
            stream.write(manifest(root, *args))
        if os.environ.get("GITHUB_OUTPUT"):
            output("GITHUB_OUTPUT", "aws_manifest_sha=" + digest(path))
        return
    require(mode == "load" and not args)
    image = verify(root, os.environ["AGENCY_AWS_MANIFEST_SHA"])
    subprocess.run(["docker", "load", "--input", str(root / "aws.tar")], check=True)
    actual = subprocess.check_output(["docker", "image", "inspect", "--format",
        "{{.Id}} {{.Os}}/{{.Architecture}}", image], text=True).strip()
    require(actual == image + " linux/amd64")
    version = subprocess.check_output(["docker", "run", "--rm", "--pull=never",
        "--network=none", "--read-only", "--cap-drop=ALL", "--security-opt=no-new-privileges",
        image, "--version"], text=True)
    require(version.startswith("aws-cli/2.43.6 "))
    output("GITHUB_ENV", "AGENCY_AWS_IMAGE_ID=" + image)
    print("PASS_AWS_HANDOFF", image)


if __name__ == "__main__":
    main(*sys.argv[1:])
