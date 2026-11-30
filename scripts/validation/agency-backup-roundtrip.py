#!/usr/bin/env python3
"""Secretless integration: real PG19 and age, simulated B2 only. No remote connection."""
import contextlib, datetime, hashlib, importlib.util, io, os, pathlib, shutil, subprocess, tempfile, time, unittest.mock, uuid

ROOT=pathlib.Path(__file__).resolve().parents[2]
spec=importlib.util.spec_from_file_location("custody",ROOT/"scripts/validation/agency-external-backup.py")
c=importlib.util.module_from_spec(spec)
spec.loader.exec_module(c)

def check(ok, message):
    if not ok: raise RuntimeError(message)

def main(p2=False):
    os.umask(0o077)
    source="agency-synthetic-"+uuid.uuid4().hex
    with tempfile.TemporaryDirectory(prefix="agency-synthetic-") as directory:
        tmp=pathlib.Path(directory)
        def local(sql):
            return c.call(["docker","exec","-i",source,"psql","-XqAt","-v","ON_ERROR_STOP=1","-U","postgres","-d","agenciador_db"],data=sql.encode()).decode().strip()
        try:
            c.call(["docker","run","-d","--network","none","--name",source,"-e","POSTGRES_HOST_AUTH_METHOD=trust","-e","POSTGRES_DB=agenciador_db",c.PG_IMAGE])
            for _ in range(60):
                if subprocess.run(["docker","exec",source,"pg_isready","-h","127.0.0.1","-U","postgres","-d","agenciador_db"],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL).returncode==0: break
                time.sleep(1)
            else: raise RuntimeError("SYNTHETIC_SOURCE_NOT_READY")
            if p2:
                local(subprocess.check_output(["python3",str(ROOT/"scripts/admin/agency-bootstrap-pg19.py")],text=True,cwd=ROOT))
            else:
                for migration in sorted((ROOT/"db/migrations").glob("000[1-5]_*.sql")):
                    local(migration.read_text())
            local("""BEGIN;
SET LOCAL ROLE agenciador_owner;
INSERT INTO agency.owner_identity(issuer,subject) VALUES('https://synthetic.invalid/','fixture-owner');
COMMIT;
INSERT INTO agency.companies(id,name,city,uf) VALUES('10000000-0000-4000-8000-000000000001','synthetic concurrency','Test','SP');
INSERT INTO agency.drivers(id,name,availability,documents_checked_at) VALUES('10000000-0000-4000-8000-000000000002','synthetic driver','available',now());
INSERT INTO agency.vehicles(id,driver_id,kind,capacity_kg,plate,documents_checked_at) VALUES('10000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000002','truck',10000,'ZZZ9Z97',now());
INSERT INTO agency.loads(id,company_id,origin,destination,cargo,weight_kg,vehicle_kind,pickup_at) VALUES('10000000-0000-4000-8000-000000000004','10000000-0000-4000-8000-000000000001','A','B','synthetic',9000,'truck',now());
INSERT INTO agency.freights(id,load_id,driver_id,vehicle_id,freight_cents,commission_cents,commission_payer) VALUES('10000000-0000-4000-8000-000000000005','10000000-0000-4000-8000-000000000004','10000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000003',10000,1000,'contractor');
BEGIN;
SET LOCAL ROLE agenciador_owner;
SET LOCAL agency.issuer='https://synthetic.invalid/';
SET LOCAL agency.subject='fixture-owner';
SELECT agency.confirm_freight('10000000-0000-4000-8000-000000000005');
COMMIT;""")
            if p2:
                local("""BEGIN; SET LOCAL ROLE agenciador_owner; SET LOCAL agency.issuer='https://synthetic.invalid/'; SET LOCAL agency.subject='fixture-owner';
SELECT agency.advance_freight('10000000-0000-4000-8000-000000000005','collecting');
SELECT agency.advance_freight('10000000-0000-4000-8000-000000000005','in_transit');
SELECT agency.confirm_delivery('10000000-0000-4000-8000-000000000005','synthetic delivery',repeat('a',64));
SELECT agency.record_commission_receipt('10000000-0000-4000-8000-000000000005',1000,'synthetic-p2-payment','2000-01-01T00:00:00Z');
SELECT agency.advance_freight('10000000-0000-4000-8000-000000000005','closed'); COMMIT;""")
            local("""CREATE ROLE agenciador_backup_login LOGIN NOINHERIT NOBYPASSRLS;
            CREATE ROLE agenciador_concurrency_login NOLOGIN NOINHERIT NOBYPASSRLS;
            SET ROLE agenciador_owner;
            GRANT USAGE ON SCHEMA agency TO agenciador_backup_login;
            GRANT SELECT ON ALL TABLES IN SCHEMA agency TO agenciador_backup_login;
            GRANT SELECT ON ALL SEQUENCES IN SCHEMA agency TO agenciador_backup_login;
            DO $$ DECLARE t text; BEGIN
            FOR t IN SELECT tablename FROM pg_tables WHERE schemaname='agency' LOOP
            EXECUTE format('CREATE POLICY backup_snapshot_read ON agency.%I FOR SELECT TO agenciador_backup_login USING (true)',t);
            END LOOP; END $$;
            RESET ROLE;""")
            keyfile=tmp/"synthetic.agekey"
            c.call(["age-keygen","-o",str(keyfile)])
            recipient=c.call(["age-keygen","-y",str(keyfile)]).decode().strip()
            identity=next(x for x in keyfile.read_text().splitlines() if x.startswith("AGE-SECRET-KEY-"))
            version="synthetic-version"
            store={}
            def fake_pg(config, command):
                check(config["PGHOST"]==c.SOURCE_HOST and config["PGUSER"]=="agenciador_backup_login","NON_SYNTHETIC_PG_ROUTE")
                return ["docker","exec","-i",source,command[0],"-U","agenciador_backup_login","-d","agenciador_db",*command[1:]],os.environ.copy()
            def fake_target(config, sql):
                check(config["PGHOST"]==c.TARGET_HOST and config["PGDATABASE"]=="agenciador_restore_db","INVALID_TARGET_BINDING")
                # Deliberately no remote connection: only local restore is exercised.
                return "t"
            def fake_aws(op,args):
                def arg(k): return args[args.index(k)+1]
                check(arg("--bucket")==c.BUCKET and arg("--key")==c.object_key(),"B2_PATH_MISMATCH")
                if op=="put-object":
                    check(os.environ["AWS_ACCESS_KEY_ID"]=="synthetic-writer" and arg("--object-lock-mode")=="COMPLIANCE","WRITE_CONTRACT_MISMATCH")
                    body=pathlib.Path(arg("--body")).read_bytes()
                    check(body.startswith(b"age-encryption.org/v1"),"NOT_ENCRYPTED")
                    store["body"]=body
                    return {"VersionId":version}
                key_id=os.environ["AWS_ACCESS_KEY_ID"]
                check(key_id in ("synthetic-reader","synthetic-restore-reader") and arg("--version-id")==version,"READ_CONTRACT_MISMATCH")
                if op=="get-object":
                    pathlib.Path(args[-1]).write_bytes(store["body"])
                    store.setdefault("readers",set()).add(key_id)
                    return {"VersionId":version}
                if op=="get-object-retention":
                    return {"Retention":{"Mode":"COMPLIANCE","RetainUntilDate":(datetime.datetime.now(datetime.timezone.utc)+datetime.timedelta(days=2)).isoformat()}}
                raise RuntimeError("UNEXPECTED_B2_OPERATION")
            def url(user,host,db): return "postgresql://"+user+":synthetic@"+host+"/"+db+"?sslmode=verify-full&channel_binding=require"
            env={"GITHUB_SHA":"a"*40,"GITHUB_RUN_ID":"1","GITHUB_RUN_ATTEMPT":"1","GITHUB_OUTPUT":str(tmp/"output"),
                "RUNNER_TEMP":str(tmp),"AGENCY_BACKUP_DATABASE_URL":url("agenciador_backup_login",c.SOURCE_HOST,"agenciador_db"),
                "AGENCY_RESTORE_DATABASE_URL":url("agenciador_restore_login",c.TARGET_HOST,"agenciador_restore_db"),
                "AGENCY_BACKUP_RECIPIENT_PUBLIC_KEY":recipient,"AGENCY_BACKUP_DECRYPTION_KEY":identity,
                "AGENCY_B2_RETENTION_DAYS":"1","AWS_ACCESS_KEY_ID":"synthetic-writer"}
            age_path=shutil.which("age")
            keygen_path=shutil.which("age-keygen")
            check(age_path and keygen_path and pathlib.Path(age_path).parent==pathlib.Path(keygen_path).parent,"AGE_TOOLS_NOT_COLOCATED")
            tool_dir=str(pathlib.Path(age_path).resolve().parent)
            with unittest.mock.patch.dict(os.environ,env,clear=True), unittest.mock.patch.object(c,"pg_command",fake_pg), unittest.mock.patch.object(c,"psql",fake_target), unittest.mock.patch.object(c,"aws",fake_aws), unittest.mock.patch.object(c,"attest_b2",lambda mode: None), contextlib.redirect_stdout(io.StringIO()):
                # Preserve only PATH for external commands, no GitHub or provider secrets.
                os.environ["PATH"]=tool_dir+":/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
                for name in ("backup","reader","restore"):
                    (tmp/name).mkdir()
                c.backup(tmp/"backup")
                values=dict(x.split("=",1) for x in (tmp/"output").read_text().splitlines())
                os.environ.update(BACKUP_KEY=values["key"],BACKUP_VERSION=values["version"],BACKUP_FINGERPRINT=values["fingerprint"],WRITER_ID_HASH=values["writer_id_hash"])
                try: c.readback(tmp/"reader")
                except ValueError as e: check(str(e)=="B2_CREDENTIAL_REUSE","UNEXPECTED_CREDENTIAL_REJECTION")
                else: raise RuntimeError("WRITER_REUSE_ACCEPTED")
                os.environ["AWS_ACCESS_KEY_ID"]="synthetic-reader"
                original=store["body"]
                store["body"]=original+b"tamper"
                try: c.readback(tmp/"reader")
                except ValueError as e: check(str(e)=="B2_READBACK_MISMATCH","UNEXPECTED_TAMPER_REJECTION")
                else: raise RuntimeError("TAMPER_ACCEPTED")
                store["body"]=original
                c.readback(tmp/"reader")
                read_values=dict(x.split("=",1) for x in (tmp/"output").read_text().splitlines())
                os.environ.update(READER_ID_HASH=read_values["reader_id_hash"],AWS_ACCESS_KEY_ID="synthetic-restore-reader")
                c.restore(tmp/"restore")
                check(store.get("readers")=={"synthetic-reader","synthetic-restore-reader"},"THREE_KEY_SEPARATION_FAILED")
            print("PASS_SYNTHETIC_P2_TEN_TABLES_DELIVERY_HISTORY_AGE_RESTORE" if p2 else "PASS_SYNTHETIC_PG19_AGE_DUMP_READBACK_RESTORE_DATA_ACL_RLS")
            print("PASS_SYNTHETIC_TAMPER_AND_KEY_REUSE_REJECTED")
        finally:
            c.call(["docker","rm","-fv",source])
            check(not c.call(["docker","ps","-aq","--filter","name=^/"+source+"$"]).strip(),"SYNTHETIC_SOURCE_RESIDUE")
    print("PASS_SYNTHETIC_SOURCE_CLEANUP_NO_REAL_B2_OR_NEON_CONNECTION")

if __name__=="__main__":
    import sys
    if len(sys.argv)>1:
        check(sys.argv[1:]==["--candidate-image","agency-pg19-remediation-candidate:local"],"INVALID_CANDIDATE_ARGUMENT")
        c.PG_IMAGE=sys.argv[2]
    main()
    c.configure_p2_synthetic()
    main(p2=True)
