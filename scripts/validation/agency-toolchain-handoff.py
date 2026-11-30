#!/usr/bin/env python3
"""Bind the audited toolchain to this exact workflow run; no provider credentials."""
import hashlib,json,os,pathlib,re,stat,subprocess,sys

NAMES=("pg19.tar","age","age-keygen")
TAG="agency-pg19-remediation-candidate:local"
def require(ok,reason):
    if not ok: raise SystemExit("BLOCKED_"+reason)
def sha(p):
    require(p.is_file() and not p.is_symlink(),"INVALID_ARTIFACT_FILE")
    with p.open("rb") as f: return hashlib.file_digest(f,"sha256").hexdigest()
def context():
    return {k:os.environ[k] for k in ("GITHUB_REPOSITORY","GITHUB_SHA","GITHUB_RUN_ID","GITHUB_RUN_ATTEMPT")}
def inspect():
    return subprocess.check_output(["docker","image","inspect","--format","{{.Id}} {{.Os}}/{{.Architecture}}",TAG],text=True).strip()
def main():
    mode,location=sys.argv[1:3]; root=pathlib.Path(location).resolve()
    manifest=root/"manifest.json"
    if mode=="seal":
        image_id=sys.argv[3]
        require(bool(re.fullmatch(r"sha256:[0-9a-f]{64}",image_id)),"INVALID_IMAGE_ID")
        m={"context":context(),"image_id":image_id,"files":{n:sha(root/n) for n in NAMES}}
        manifest.write_text(json.dumps(m,sort_keys=True,separators=(",",":"))+"\n")
        digest=sha(manifest)
        print("PASS_TOOLCHAIN_SEALED",digest)
        if os.environ.get("GITHUB_OUTPUT"):
            with open(os.environ["GITHUB_OUTPUT"],"a") as f:f.write("manifest_sha="+digest+"\n")
        return
    require(mode=="load","INVALID_MODE")
    expected=os.environ["AGENCY_TOOLCHAIN_MANIFEST_SHA"]
    require(bool(re.fullmatch(r"[0-9a-f]{64}",expected)) and sha(manifest)==expected,"MANIFEST_FINGERPRINT_MISMATCH")
    m=json.loads(manifest.read_text())
    require(m["context"]==context(),"TOOLCHAIN_CONTEXT_MISMATCH")
    require(set(m["files"])==set(NAMES) and {p.name for p in root.iterdir()}==set(NAMES)|{"manifest.json"},"ARTIFACT_INVENTORY_MISMATCH")
    require(all(sha(root/n)==m["files"][n] for n in NAMES),"ARTIFACT_FINGERPRINT_MISMATCH")
    require(bool(re.fullmatch(r"sha256:[0-9a-f]{64}",m["image_id"])),"INVALID_IMAGE_ID")
    subprocess.run(["docker","load","--input",str(root/"pg19.tar")],check=True)
    require(inspect()==m["image_id"]+" linux/amd64","IMAGE_ID_OR_ARCH_MISMATCH")
    for n in ("age","age-keygen"): (root/n).chmod(stat.S_IRUSR|stat.S_IWUSR|stat.S_IXUSR)
    with open(os.environ["GITHUB_ENV"],"a") as f:
        f.write("AGENCY_PG_IMAGE_ID="+m["image_id"]+"\nAGENCY_AGE_SHA256="+m["files"]["age"]+"\n")
    with open(os.environ["GITHUB_PATH"],"a") as f:f.write(str(root)+"\n")
    print("PASS_AUDITED_TOOLCHAIN_HANDOFF",expected,m["image_id"])
if __name__=="__main__":main()
