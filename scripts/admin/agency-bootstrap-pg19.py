#!/usr/bin/env python3
"""Emit a single-transaction fresh bootstrap. Never stamp an existing database."""
import hashlib,json,pathlib,re,subprocess
root=pathlib.Path(__file__).resolve().parents[2]
manifest=json.loads((root/"db/migrations.sha256.json").read_text())
commit=subprocess.check_output(["git","rev-parse","HEAD"],cwd=root,text=True).strip()
if not re.fullmatch("[0-9a-f]{40}",commit): raise SystemExit("BAD_COMMIT")
if list(manifest)!=[f"{i:04}" for i in range(1,10)]: raise SystemExit("BAD_MANIFEST")
if [p.relative_to(root).as_posix() for p in sorted((root/"db/migrations").glob("*.sql"))]!=[v["file"] for v in manifest.values()]: raise SystemExit("UNEXPECTED_MIGRATION_SET")
parts=[]
for version,entry in manifest.items():
    raw=(root/entry["file"]).read_bytes()
    if hashlib.sha256(raw).hexdigest()!=entry["sha256"]: raise SystemExit("MIGRATION_HASH_MISMATCH_"+version)
    sql=raw.decode("utf-8")
    sql,n=re.subn(r"(?m)^BEGIN;[ \t]*$","",sql,count=1)
    sql,m=re.subn(r"(?m)^COMMIT;[ \t]*$","",sql,count=1)
    if n!=1 or m!=1: raise SystemExit("INVALID_TRANSACTION_WRAPPER_"+version)
    parts.append(sql+"\nRESET ROLE;\n")
print("BEGIN; SELECT pg_advisory_xact_lock(20261130,7);")
print("""DO $$ BEGIN
 IF current_setting('server_version_num')::int/10000<>19 OR to_regnamespace('agency') IS NOT NULL
 OR EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN ('agenciador_owner','agenciador_runtime','agenciador_migrator','agenciador_audit_reader','agenciador_migrator_login','agenciador_runtime_login','agenciador_audit_login'))
 THEN RAISE EXCEPTION 'FRESH_PG19_BOOTSTRAP_REQUIRED'; END IF;
 END $$;""")
print("SET LOCAL agency.migration_source_commit = '%s';" % commit)
print("SET LOCAL agency.migration_0009_sha256 = '%s';" % manifest["0009"]["sha256"])
print("\n".join(parts))
print("SET LOCAL ROLE agenciador_owner;")
for version,entry in manifest.items():
    if version == "0009":
        continue
    print("INSERT INTO agency.schema_migrations(version,sha256,source_commit) VALUES ('%s','%s','%s');"%(version,entry["sha256"],commit))
print("COMMIT;")
