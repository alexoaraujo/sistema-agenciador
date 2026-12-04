#!/usr/bin/env python3
"""Dedicated external recovery executor. Never use Production or a PR event."""
import urllib.request, urllib.error, ssl
import base64, hashlib, json, os, pathlib, re, subprocess, sys, tarfile, tempfile, datetime, urllib.parse, uuid

SOURCE_HOST = "ep-mute-lab-b6pm6iwg.c-2.sa-east-1.aws.neon.tech"
TARGET_HOST = "ep-weathered-bread-b63z2akl.c-2.sa-east-1.aws.neon.tech"
BUCKET = "sistema-agenciador-backups"
BUCKET_ID = "559262fbf4512aaeaa280611"
PG_IMAGE = "agency-pg19-remediation-candidate:local"
AWS_IMAGE = "amazon/aws-cli@sha256:1f09692d3f91a0f41f76c286329fd5ca424b41b586b1853b4206414fb9ca4ac3"
PREFIX = "sistema-agenciador/backups/"
ENDPOINT = "https://s3.us-east-005.backblazeb2.com"
PROFILE_VERSION = 1
TABLES = ("audit_events","commission_receipts","commission_reversals","companies","drivers","freights","loads","owner_identity","vehicles")
ROLES = ("agenciador_owner","agenciador_migrator","agenciador_runtime","agenciador_audit_reader","agenciador_backup_login","agenciador_migrator_login","agenciador_runtime_login","agenciador_audit_login","agenciador_concurrency_login")

def require(ok, reason):
    if not ok:
        raise ValueError(reason)

def env(key):
    value = os.environ.get(key, "")
    require(bool(value), "MISSING_" + key)
    return value

def call(args, *, data=None, output=None, child_env=None):
    result = subprocess.run(args, input=data, stdout=output or subprocess.PIPE,
                            stderr=subprocess.PIPE, env=child_env, timeout=300)
    require(result.returncode == 0, "COMMAND_FAILED_" + args[0])
    return result.stdout

def sha(path):
    with open(path, "rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()

def pg_env(url, host, db, user):
    p = urllib.parse.urlsplit(url)
    q = urllib.parse.parse_qs(p.query, strict_parsing=True, keep_blank_values=True)
    password = urllib.parse.unquote(p.password or "")
    require(p.scheme in ("postgres","postgresql") and p.hostname == host
            and p.port in (None,5432) and p.path == "/" + db
            and urllib.parse.unquote(p.username or "") == user and password
            and not any(ch in password for ch in ("\r","\n","\x00"))
            and not p.fragment
            and q == {"sslmode":["verify-full"],"channel_binding":["require"]}, "DATABASE_BINDING_REJECTED")
    return dict(PGHOST=host, PGPORT="5432", PGDATABASE=db, PGUSER=user,
                PGPASSWORD=password, PGSSLMODE="verify-full", PGSSLROOTCERT="system",
                PGCHANNELBINDING="require", PGGSSENCMODE="disable",
                PGSSLMINPROTOCOLVERSION="TLSv1.2", PGCONNECT_TIMEOUT="15")

def pg_command(config, command):
    # Pass only named libpq variables to the disposable client container.
    return ["docker","run","--pull=never","--rm","-i",*sum((["-e",k] for k in config),[]),
            PG_IMAGE,*command], {**os.environ,**config}

def psql(config, sql):
    args, child = pg_command(config,["psql","-XqAt","-v","ON_ERROR_STOP=1"])
    return call(args,data=sql.encode(),child_env=child).decode().strip()

def baseline_sql():
    rows = ["SELECT '%s' AS name,count(*) AS n,encode(sha256(convert_to(coalesce(string_agg(to_jsonb(t)::text,E'\\n' ORDER BY to_jsonb(t)::text COLLATE \"C\"),''),'UTF8')),'hex') AS digest FROM agency.%s t" % (t,t) for t in TABLES]
    return "SELECT jsonb_object_agg(name,jsonb_build_array(n,digest)) FROM ("+" UNION ALL ".join(rows)+") q;"

# The P2 profile is exercised only by the secretless integration harness for now.
# The production-facing executor remains pinned to the reviewed legacy source.
P2_HASHES = {"0001":"1667fd31ba9bbb1a556c52a7892e99f25cd7f9503df9566471dcfc385bc1ef25","0002":"a1be30ccda5361cdf133d500272c7458490a224a495152ea0ca7b7378d04d6c9","0003":"6b727f05e00b1ab5334016ef4ceb43a64686f1b04482ca6143f1e599c2a58d43","0004":"677a9436cd6d83568d822d52004e24582d2a98b2e3209f7309039aff66b9a8b0","0005":"4e788b862cc4b0ad8f5a9a5c319403df9983c6139bf78aad324072fd951624b2","0006":"6cfc6c020c424744437c575ed26e23f43042c2d4d1f84ed05288d33cd8451563","0007":"467abce310102540782b84a72a2d78f3c2566da31def033126b61af28abb9766","0008":"523d9f20a2c8920dceab6962732f883e4bc3e4f4d9da99f3e009c8f123f64e27"}
def configure_p2_synthetic():
    global TABLES, PROFILE_VERSION
    TABLES = tuple(sorted((*TABLES, "schema_migrations")))
    PROFILE_VERSION = 2

def history_guard():
    expected=json.dumps(P2_HASHES,sort_keys=True)
    return "(SELECT count(*)=8 AND coalesce(jsonb_object_agg(version,sha256),'{}'::jsonb)='" + expected + "'::jsonb FROM agency.schema_migrations)"

def p2_source_guard():
    names=",".join("'"+name+"'" for name in TABLES)
    return (" AND "+history_guard()
      +" AND (SELECT array_agg(c.relname::text ORDER BY c.relname)=ARRAY["+names+"]::text[] FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='agency' AND c.relkind='r')"
      +" AND (SELECT rolcanlogin AND NOT rolinherit AND NOT rolreplication FROM pg_roles WHERE rolname=current_user)"
      +" AND NOT pg_has_role(current_user,'agenciador_owner','MEMBER') AND NOT pg_has_role(current_user,'agenciador_migrator','MEMBER') AND NOT pg_has_role(current_user,'agenciador_runtime','MEMBER')"
      +" AND NOT pg_has_role(current_user,'agenciador_audit_reader','MEMBER')"
      +" AND NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='neon_superuser' AND pg_has_role(current_user,oid,'MEMBER'))")

def p2_restore_guard():
    return """ AND """+history_guard()+"""
      AND (SELECT count(*)=10 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='agency' AND c.relkind='r')
      AND (SELECT count(*)=3 FROM pg_trigger WHERE NOT tgisinternal AND tgenabled IN ('O','A') AND ((tgrelid='agency.freights'::regclass AND tgname='delivery_evidence_immutable') OR (tgrelid='agency.schema_migrations'::regclass AND tgname='schema_migrations_append_only') OR (tgrelid='agency.audit_events'::regclass AND tgname='audit_events_append_only')))
      AND EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='agency.freights'::regclass AND conname='freight_delivery_evidence' AND convalidated)
      AND NOT EXISTS (SELECT 1 FROM agency.freights WHERE status IN ('delivered','closed') AND (delivery_attested_at IS NULL OR delivery_attested_by IS NULL OR delivery_reference IS NULL OR delivery_sha256 IS NULL OR delivery_sha256 !~ '^[0-9a-f]{64}$'))
      AND has_function_privilege('agenciador_runtime','agency.confirm_delivery(uuid,text,text)','EXECUTE')
      AND has_function_privilege('agenciador_runtime','agency.migration_history_matches(jsonb)','EXECUTE')
      AND NOT has_table_privilege('agenciador_runtime','agency.schema_migrations','SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
      AND NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='agency' AND c.relkind='r' AND has_table_privilege('agenciador_runtime',c.oid,'INSERT,UPDATE,DELETE,TRUNCATE'))"""

def source_guard():
    query = """SELECT current_setting('server_version_num')::int/10000=19
      AND current_user='agenciador_backup_login'
      AND NOT (SELECT rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb FROM pg_roles WHERE rolname=current_user)
      AND (SELECT count(*)=9 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='agency' AND c.relkind='r' AND c.relrowsecurity AND c.relforcerowsecurity
      AND has_table_privilege(current_user,c.oid,'SELECT')
      AND NOT has_table_privilege(current_user,c.oid,'INSERT,UPDATE,DELETE,TRUNCATE'))
      AND (SELECT count(*)=9 FROM pg_policies WHERE schemaname='agency' AND policyname='backup_snapshot_read'
      AND roles=ARRAY[current_user::name] AND cmd='SELECT' AND qual='true' AND permissive='PERMISSIVE')
      AND NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='agency' AND permissive='RESTRICTIVE');"""
    if PROFILE_VERSION==2: query=query.rstrip(';').replace('count(*)=9','count(*)=10')+p2_source_guard()+';'
    return query

def schema_guard():
    query = """SELECT (SELECT count(*)=9 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='agency' AND c.relkind='r' AND c.relrowsecurity AND c.relforcerowsecurity)
      AND (SELECT count(*)=2 FROM pg_trigger WHERE NOT tgisinternal AND tgenabled='O' AND tgname IN ('receipts_append_only','reversals_append_only') AND tgrelid IN ('agency.commission_receipts'::regclass,'agency.commission_reversals'::regclass))
      AND NOT has_table_privilege('agenciador_runtime','agency.commission_receipts','SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
      AND NOT has_table_privilege('agenciador_runtime','agency.commission_reversals','SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
      AND NOT has_table_privilege('agenciador_runtime','agency.commission_ledger','SELECT')
      AND NOT has_function_privilege('agenciador_runtime','agency.reverse_commission_receipt(uuid,text,timestamptz)','EXECUTE')
      AND NOT EXISTS (SELECT 1 FROM agency.freights f LEFT JOIN
      (SELECT freight_id,sum(signed_cents) AS total FROM agency.commission_ledger GROUP BY freight_id) l ON l.freight_id=f.id
      WHERE f.received_cents<>coalesce(l.total,0));"""
    if PROFILE_VERSION==2:
        query=query.rstrip(";").replace("count(*)=9","count(*)=10").replace("AND NOT has_function_privilege('agenciador_runtime','agency.reverse_commission_receipt(uuid,text,timestamptz)','EXECUTE')","AND has_function_privilege('agenciador_runtime','agency.reverse_commission_receipt(uuid,text,timestamptz)','EXECUTE')")+p2_restore_guard()+";"
    return query

def b2_binding():
    require(env("AGENCY_B2_BUCKET")==BUCKET and env("AGENCY_B2_BUCKET_ID")==BUCKET_ID
            and env("AGENCY_B2_PREFIX")==PREFIX and env("AGENCY_B2_REGION")=="us-east-005"
            and env("AGENCY_B2_ENDPOINT")==ENDPOINT,"B2_BINDING_REJECTED")

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None

def b2_json(url, authorization, body=None):
    req=urllib.request.Request(url,headers={"Authorization":authorization,"Content-Type":"application/json"},
                               data=None if body is None else json.dumps(body).encode())
    opener=urllib.request.build_opener(urllib.request.ProxyHandler({}),NoRedirect(),
                                       urllib.request.HTTPSHandler(context=ssl.create_default_context()))
    try:
        with opener.open(req,timeout=20) as response:
            return json.loads(response.read(1024*1024))
    except urllib.error.HTTPError as e:
        raise ValueError("B2_HTTP_"+str(e.code)) from None

def attest_b2(mode):
    b2_binding()
    auth=base64.b64encode((env("AWS_ACCESS_KEY_ID")+":"+env("AWS_SECRET_ACCESS_KEY")).encode()).decode()
    result=b2_json("https://api.backblazeb2.com/b2api/v4/b2_authorize_account","Basic "+auth)
    api=result["apiInfo"]["storageApi"]
    allowed=api["allowed"]
    require(api["s3ApiUrl"]==ENDPOINT and allowed["buckets"]==[{"id":BUCKET_ID,"name":BUCKET}]
            and allowed["namePrefix"]==PREFIX,"B2_KEY_SCOPE_REJECTED")
    common={"listBuckets","readBucketRetentions"}
    required=common|({"writeFiles","writeFileRetentions"} if mode=="backup" else {"readFiles","readFileRetentions"})
    caps=set(allowed["capabilities"])
    require(required<=caps<=required|{"readBuckets","listFiles","readBucketEncryption"},"B2_KEY_CAPABILITIES_REJECTED")
    url=api["apiUrl"]
    require(re.fullmatch(r"https://api[0-9]+\.backblazeb2\.com",url),"B2_API_HOST_REJECTED")
    buckets=b2_json(url+"/b2api/v4/b2_list_buckets",result["authorizationToken"],
                    {"accountId":result["accountId"],"bucketId":BUCKET_ID})["buckets"]
    require(len(buckets)==1 and buckets[0]["bucketId"]==BUCKET_ID and buckets[0]["bucketName"]==BUCKET
            and buckets[0]["bucketType"]=="allPrivate","B2_BUCKET_PRIVACY_REJECTED")
    lock=buckets[0]["fileLockConfiguration"]
    require(lock["isClientAuthorizedToRead"] is True and lock["value"]["isFileLockEnabled"] is True,"B2_OBJECT_LOCK_REJECTED")
    print("PASS_B2_KEY_SCOPE_PRIVATE_BUCKET_OBJECT_LOCK",mode)

def aws(op, args):
    b2_binding()
    require(op in ("put-object","get-object","get-object-retention"),"B2_OPERATION_REJECTED")
    # No plaintext directories are mounted; only the exact ciphertext file.
    args=list(args)
    mounts=[]
    if op in ("put-object","get-object"):
        i=args.index("--body")+1 if op=="put-object" else len(args)-1
        path=pathlib.Path(args[i]).resolve()
        if op=="get-object": path.touch(mode=0o600,exist_ok=False)
        require(path.is_file() and path.name=="agency.tar.age","CIPHERTEXT_PATH_REJECTED")
        mounts=["--mount","type=bind,source="+str(path)+",target=/custody.age"+(",readonly" if op=="put-object" else "")]
        args[i]="/custody.age"
    child={k:env(k) for k in ("AWS_ACCESS_KEY_ID","AWS_SECRET_ACCESS_KEY")}
    child.update(AWS_REQUEST_CHECKSUM_CALCULATION="WHEN_REQUIRED",AWS_RESPONSE_CHECKSUM_VALIDATION="WHEN_REQUIRED",
                 AWS_EC2_METADATA_DISABLED="true",AWS_PAGER="",HOME="/tmp")
    command=["docker","run","--rm","--platform","linux/amd64","--read-only","--tmpfs","/tmp:rw,noexec,nosuid,size=64m",
             "--cap-drop","ALL","--security-opt","no-new-privileges","--user",str(os.getuid())+":"+str(os.getgid()),
             *sum((["-e",k] for k in child),[]),*mounts,AWS_IMAGE,"--no-cli-pager","--endpoint-url",ENDPOINT,
             "--region","us-east-005","--output","json","s3api",op,*args]
    return json.loads(call(command,child_env={**os.environ,**child}) or b"{}")

def output(**values):
    with open(env("GITHUB_OUTPUT"),"a") as f:
        for k,v in values.items():
            require("\n" not in str(v) and "\r" not in str(v),"INVALID_OUTPUT")
            f.write(f"{k}={v}\n")

def verify_context():
    require(env("GITHUB_REPOSITORY")=="alexoaraujo/sistema-agenciador"
            and env("GITHUB_EVENT_NAME")=="workflow_dispatch" and env("GITHUB_REF")=="refs/heads/main"
            and env("GITHUB_SHA")==env("APPROVED_SHA")
            and re.fullmatch("[0-9a-f]{40}",env("APPROVED_SHA")), "UNTRUSTED_EXECUTOR")

def object_key():
    run,attempt=env("GITHUB_RUN_ID"),env("GITHUB_RUN_ATTEMPT")
    require(run.isdigit() and attempt.isdigit(),"INVALID_RUN")
    return PREFIX+("p2/" if PROFILE_VERSION==2 else "")+env("GITHUB_SHA")+"/"+run+"-"+attempt+"/agency.tar.age"

def require_audited_toolchain():
    global PG_IMAGE
    import shutil
    image=env("AGENCY_PG_IMAGE_ID")
    require(re.fullmatch(r"sha256:[0-9a-f]{64}",image),"INVALID_AUDITED_IMAGE_ID")
    require(call(["docker","image","inspect","--format","{{.Id}} {{.Os}}/{{.Architecture}}",image]).decode().strip()==image+" linux/amd64","AUDITED_IMAGE_MISMATCH")
    executable=shutil.which("age")
    require(executable and sha(pathlib.Path(executable))==env("AGENCY_AGE_SHA256"),"AUDITED_AGE_MISMATCH")
    PG_IMAGE=image

def backup(tmp):
    attest_b2("backup")
    cfg=pg_env(env("AGENCY_BACKUP_DATABASE_URL"),SOURCE_HOST,"agenciador_db","agenciador_backup_login")
    recipient=env("AGENCY_BACKUP_RECIPIENT_PUBLIC_KEY").strip()
    require(re.fullmatch(r"age1[0-9a-z]{58}",recipient),"AGE_RECIPIENT_REQUIRED")
    days=env("AGENCY_B2_RETENTION_DAYS")
    require(days.isdigit() and 1<=int(days)<=90,"RETENTION_APPROVAL_REQUIRED")
    args,child=pg_command(cfg,["psql","-XqAt","-v","ON_ERROR_STOP=1"])
    with subprocess.Popen(args,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True,env=child) as session:
        def query(sql):
            session.stdin.write(sql+"\n"); session.stdin.flush()
            line=session.stdout.readline().strip()
            require(bool(line),"SNAPSHOT_SESSION_FAILED")
            return line
        try:
            session.stdin.write("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;\nSET LOCAL timezone='UTC';\n")
            require(query(source_guard())=="t","SOURCE_PRIVILEGES_OR_RLS_REJECTED")
            snap=query("SELECT pg_export_snapshot();")
            require(re.fullmatch("[0-9A-Fa-f-]+",snap),"INVALID_SNAPSHOT")
            manifest=json.loads(query(baseline_sql()))
            require(set(manifest)==set(TABLES),"BASELINE_INCOMPLETE")
            dump=tmp/"agency.dump"
            args,child=pg_command(cfg,["pg_dump","--format=custom","--schema=agency","--enable-row-security","--snapshot="+snap])
            with dump.open("wb") as f: call(args,output=f,child_env=child)
        finally:
            try:
                session.stdin.write("ROLLBACK;\n\\q\n");session.stdin.flush()
            except BrokenPipeError: pass
            session.wait(timeout=20)
            require(session.returncode==0,"SNAPSHOT_SESSION_EXIT_FAILED")
    require(dump.stat().st_size>0,"EMPTY_DUMP")
    meta={"schema":PROFILE_VERSION,"sha":env("GITHUB_SHA"),"source_host":SOURCE_HOST,"dump_sha256":sha(dump),"tables":manifest}
    (tmp/"manifest.json").write_text(json.dumps(meta,sort_keys=True))
    bundle=tmp/"agency.tar"
    with tarfile.open(bundle,"w") as tar:
        for name in ("agency.dump","manifest.json"): tar.add(tmp/name,arcname=name)
    cipher=tmp/"agency.tar.age"
    call(["age","-r",recipient,"-o",str(cipher),str(bundle)])
    digest=sha(cipher)
    retention=(datetime.datetime.now(datetime.timezone.utc)+datetime.timedelta(days=int(days))).isoformat()
    with cipher.open("rb") as f:
        md5=base64.b64encode(hashlib.file_digest(f,lambda: hashlib.md5(usedforsecurity=False)).digest()).decode()
    result=aws("put-object",["--bucket",BUCKET,"--key",object_key(),"--body",str(cipher),
        "--content-md5",md5,"--object-lock-mode","COMPLIANCE","--object-lock-retain-until-date",retention])
    version=result.get("VersionId","")
    require(bool(version) and version!="null","B2_VERSION_MISSING")
    output(key=object_key(),version=version,fingerprint=digest,writer_id_hash=hashlib.sha256(env("AWS_ACCESS_KEY_ID").encode()).hexdigest())
    print("PASS_ENCRYPTED_B2_UPLOAD_VERSIONED",digest)

def readback(tmp):
    attest_b2("readback")
    key,version,digest=env("BACKUP_KEY"),env("BACKUP_VERSION"),env("BACKUP_FINGERPRINT")
    require(key==object_key() and re.fullmatch("[0-9a-f]{64}",digest),"INVALID_BACKUP_REFERENCE")
    require(hashlib.sha256(env("AWS_ACCESS_KEY_ID").encode()).hexdigest()!=env("WRITER_ID_HASH"),"B2_CREDENTIAL_REUSE")
    ref=["--bucket",BUCKET,"--key",key,"--version-id",version]
    target=tmp/"agency.tar.age"
    meta=aws("get-object",[*ref,str(target)])
    require(meta.get("VersionId")==version and sha(target)==digest,"B2_READBACK_MISMATCH")
    retention=aws("get-object-retention",ref).get("Retention",{})
    require(retention.get("Mode")=="COMPLIANCE" and datetime.datetime.fromisoformat(retention["RetainUntilDate"].replace("Z","+00:00"))>datetime.datetime.now(datetime.timezone.utc),"B2_RETENTION_NOT_VERIFIED")
    output(reader_id_hash=hashlib.sha256(env("AWS_ACCESS_KEY_ID").encode()).hexdigest())
    print("PASS_INDEPENDENT_B2_READBACK_SHA256_COMPLIANCE",digest)

def unpack(bundle,tmp):
    with tarfile.open(bundle,"r:") as tar:
        members=tar.getmembers()
        require(len(members)==2 and {m.name for m in members}=={"agency.dump","manifest.json"}
                and all(m.isfile() for m in members),"INVALID_BUNDLE")
        for m in members:
            with tar.extractfile(m) as src, (tmp/m.name).open("wb") as dst:
                while chunk:=src.read(1024*1024): dst.write(chunk)

def restore(tmp):
    # A third, independent read-only B2 key downloads the exact immutable version.
    attest_b2("readback")
    key,version,digest=env("BACKUP_KEY"),env("BACKUP_VERSION"),env("BACKUP_FINGERPRINT")
    require(key==object_key() and re.fullmatch("[0-9a-f]{64}",digest),"INVALID_RESTORE_BACKUP_REFERENCE")
    restore_id_hash=hashlib.sha256(env("AWS_ACCESS_KEY_ID").encode()).hexdigest()
    require(restore_id_hash not in (env("WRITER_ID_HASH"),env("READER_ID_HASH")),"B2_RESTORE_CREDENTIAL_REUSE")
    ref=["--bucket",BUCKET,"--key",key,"--version-id",version]
    cipher=tmp/"agency.tar.age"
    meta=aws("get-object",[*ref,str(cipher)])
    require(meta.get("VersionId")==version and sha(cipher)==digest,"RESTORE_CIPHERTEXT_MISMATCH")
    retention=aws("get-object-retention",ref).get("Retention",{})
    require(retention.get("Mode")=="COMPLIANCE" and datetime.datetime.fromisoformat(retention["RetainUntilDate"].replace("Z","+00:00"))>datetime.datetime.now(datetime.timezone.utc),"RESTORE_B2_RETENTION_NOT_VERIFIED")
    print("PASS_THIRD_B2_READ_KEY_VERSION_FINGERPRINT_COMPLIANCE")
    identity=tmp/"identity.txt";identity.write_text(env("AGENCY_BACKUP_DECRYPTION_KEY").strip()+"\n")
    require(re.fullmatch(r"AGE-SECRET-KEY-1[0-9A-Z]+\n",identity.read_text()),"AGE_IDENTITY_REQUIRED")
    bundle=tmp/"agency.tar"
    call(["age","-d","-i",str(identity),"-o",str(bundle),str(cipher)])
    unpack(bundle,tmp)
    meta=json.loads((tmp/"manifest.json").read_text())
    require(meta["schema"]==PROFILE_VERSION and meta["sha"]==env("GITHUB_SHA") and meta["source_host"]==SOURCE_HOST
            and meta["dump_sha256"]==sha(tmp/"agency.dump") and set(meta["tables"])==set(TABLES),"RESTORE_MANIFEST_MISMATCH")
    # Check the reserved Neon target remains empty. No privilege elevation or remote writes.
    cfg=pg_env(env("AGENCY_RESTORE_DATABASE_URL"),TARGET_HOST,"agenciador_restore_db","agenciador_restore_login")
    empty="SELECT current_setting('server_version_num')::int/10000=19 AND NOT EXISTS(SELECT 1 FROM pg_namespace WHERE nspname='agency') AND NOT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname NOT LIKE 'pg_toast%' AND n.nspname NOT LIKE 'pg_temp%' AND c.relkind IN ('r','p','v','m','S','f'));"
    require(psql(cfg,empty)=="t","NEON_TARGET_NOT_EMPTY")
    # Independent fresh cluster, with no network and no source role passwords.
    name="agency-recovery-"+uuid.uuid4().hex
    try:
        call(["docker","run","--pull=never","-d","--name",name,"--network","none","-e","POSTGRES_HOST_AUTH_METHOD=trust","-e","POSTGRES_DB=agenciador_restore_db",PG_IMAGE])
        import time
        for _ in range(60):
            if subprocess.run(["docker","exec",name,"pg_isready","-h","127.0.0.1","-U","postgres","-d","agenciador_restore_db"],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL).returncode==0: break
            time.sleep(1)
        else: raise ValueError("RESTORE_CLUSTER_NOT_READY")
        def local(sql):
            return call(["docker","exec","-i",name,"psql","-XqAt","-v","ON_ERROR_STOP=1","-U","postgres","-d","agenciador_restore_db"],data=sql.encode()).decode().strip()
        require(local("SELECT current_setting('server_version_num')::int/10000;")=="19","RESTORE_VERSION_MISMATCH")
        local("".join("CREATE ROLE "+r+" NOLOGIN NOINHERIT NOBYPASSRLS;" for r in ROLES))
        local("GRANT agenciador_runtime TO agenciador_runtime_login WITH INHERIT FALSE, SET TRUE;")
        local("GRANT agenciador_audit_reader TO agenciador_audit_login WITH INHERIT FALSE, SET TRUE;")
        local("GRANT agenciador_migrator TO agenciador_migrator_login WITH INHERIT FALSE, SET TRUE;")
        local("GRANT agenciador_owner TO agenciador_migrator WITH INHERIT FALSE, SET TRUE;")
        call(["docker","exec","-i",name,"pg_restore","-U","postgres","-d","agenciador_restore_db","--single-transaction","--exit-on-error"],data=(tmp/"agency.dump").read_bytes())
        require(json.loads(local("SET timezone='UTC';"+baseline_sql()))==meta["tables"],"RESTORED_DATA_MISMATCH")
        require(local(schema_guard())=="t","RESTORED_RLS_ACL_LEDGER_MISMATCH")
        require(local("SET ROLE agenciador_runtime; SELECT count(*) FROM agency.companies;")=="0","RESTORED_RUNTIME_NOT_DENIED")
        print("PASS_B2_PG19_INDEPENDENT_LOCAL_RESTORE_DATA_RLS_ACL_LEDGER")
    finally:
        # Remove only the unique container created by this run and its anonymous volumes.
        call(["docker","rm","-fv",name])
        require(not call(["docker","ps","-aq","--filter","name=^/"+name+"$"]).strip(),"RESTORE_CONTAINER_RESIDUE")
    require(psql(cfg,empty)=="t","NEON_TARGET_BASELINE_CHANGED")
    print("PASS_LOCAL_CONTAINER_CLEANUP_NEON_TARGET_UNCHANGED")
    print("NEON_REMOTE_RESTORE_NOT_EXECUTED")

def selftest():
    configure_p2_synthetic()
    require(PROFILE_VERSION == 2 and len(TABLES) == 10 and "schema_migrations" in TABLES,
            "SELFTEST_P2_PROFILE")
    source_sql = source_guard()
    restore_sql = schema_guard()
    for marker in ("array_agg(c.relname::text ORDER BY c.relname)", "agenciador_audit_reader",
                   "neon_superuser", "rolcanlogin", "schema_migrations"):
        require(marker in source_sql, "SELFTEST_P2_SOURCE_GUARD")
    for marker in ("delivery_evidence_immutable", "schema_migrations_append_only",
                   "audit_events_append_only", "freight_delivery_evidence",
                   "agency.confirm_delivery", "agency.migration_history_matches",
                   "has_table_privilege('agenciador_runtime'"):
        require(marker in restore_sql, "SELFTEST_P2_RESTORE_GUARD")
    print("PASS_P2_SOURCE_AND_RESTORE_GUARDS_SQL_CONTRACT")
    good="postgresql://agenciador_backup_login:synthetic@"+SOURCE_HOST+"/agenciador_db?sslmode=verify-full&channel_binding=require"
    for host,db,user in ((SOURCE_HOST,"agenciador_db","agenciador_backup_login"),
                         (TARGET_HOST,"agenciador_restore_db","agenciador_restore_login")):
        url="postgresql://"+user+":synthetic@"+host+"/"+db+"?sslmode=verify-full&channel_binding=require"
        cfg=pg_env(url,host,db,user)
        require(all(cfg[k]==v for k,v in {"PGSSLMODE":"verify-full","PGSSLROOTCERT":"system",
                "PGCHANNELBINDING":"require","PGGSSENCMODE":"disable","PGSSLMINPROTOCOLVERSION":"TLSv1.2"}.items()),"SELFTEST_TLS")
        for bad in (url.replace("&channel_binding=require",""),url+"&channel_binding=require",
                    url+"&sslmode=",url.replace("synthetic@","synthetic%0A@"),
                    url.replace("synthetic@","synthetic%00@"),url.replace(host,host.replace(".","-pooler.",1))):
            try: pg_env(bad,host,db,user)
            except ValueError: pass
            else: raise AssertionError("unsafe TLS URL accepted")
    for bad in (good.replace(SOURCE_HOST,TARGET_HOST),good.replace("verify-full","require"),good.replace("agenciador_backup_login","agenciador_db_owner"),good+"&options=x",good.replace("channel_binding=require","channel_binding=disable")):
        try: pg_env(bad,SOURCE_HOST,"agenciador_db","agenciador_backup_login")
        except ValueError: pass
        else: raise AssertionError("unsafe URL accepted")
    with tempfile.TemporaryDirectory() as d:
        tmp=pathlib.Path(d);(tmp/"agency.dump").write_bytes(b"synthetic");(tmp/"manifest.json").write_text("{}")
        with tarfile.open(tmp/"test.tar","w") as tar:
            for n in ("agency.dump","manifest.json"): tar.add(tmp/n,arcname=n)
        unpack(tmp/"test.tar",tmp)
        with tarfile.open(tmp/"bad.tar","w") as tar: tar.add(tmp/"agency.dump",arcname="../escape")
        try: unpack(tmp/"bad.tar",tmp)
        except ValueError: pass
        else: raise AssertionError("unsafe archive accepted")
    print("PASS_BACKUP_EXECUTOR_CONTRACT_SYNTHETIC")

if __name__=="__main__":
    os.umask(0o077)
    try:
        mode=sys.argv[1] if len(sys.argv)>1 else ""
        if mode=="selftest":
            selftest()
        else:
            raise ValueError("LEGACY_EXECUTOR_RETIRED")
    except Exception as e:
        # Never print command stderr, URL, key, data, or untrusted provider responses.
        print("BLOCKED_"+(str(e) if isinstance(e,ValueError) and re.fullmatch("[A-Z0-9_ -]+",str(e)) else type(e).__name__),file=sys.stderr)
        sys.exit(1)
),false) AND coalesce(jsonb_object_agg(version,sha256),'{}'::jsonb)='"+expected+"'::jsonb FROM agency.schema_migrations)"

def p2_source_guard():
    names=",".join("'"+name+"'" for name in TABLES)
    return (" AND "+history_guard()
      +" AND (SELECT array_agg(c.relname::text ORDER BY c.relname)=ARRAY["+names+"]::text[] FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='agency' AND c.relkind='r')"
      +" AND (SELECT rolcanlogin AND NOT rolinherit AND NOT rolreplication FROM pg_roles WHERE rolname=current_user)"
      +" AND NOT pg_has_role(current_user,'agenciador_owner','MEMBER') AND NOT pg_has_role(current_user,'agenciador_migrator','MEMBER') AND NOT pg_has_role(current_user,'agenciador_runtime','MEMBER')"
      +" AND NOT pg_has_role(current_user,'agenciador_audit_reader','MEMBER')"
      +" AND NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='neon_superuser' AND pg_has_role(current_user,oid,'MEMBER'))")

def p2_restore_guard():
    return """ AND """+history_guard()+"""
      AND (SELECT count(*)=10 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='agency' AND c.relkind='r')
      AND (SELECT count(*)=3 FROM pg_trigger WHERE NOT tgisinternal AND tgenabled IN ('O','A') AND ((tgrelid='agency.freights'::regclass AND tgname='delivery_evidence_immutable') OR (tgrelid='agency.schema_migrations'::regclass AND tgname='schema_migrations_append_only') OR (tgrelid='agency.audit_events'::regclass AND tgname='audit_events_append_only')))
      AND EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='agency.freights'::regclass AND conname='freight_delivery_evidence' AND convalidated)
      AND NOT EXISTS (SELECT 1 FROM agency.freights WHERE status IN ('delivered','closed') AND (delivery_attested_at IS NULL OR delivery_attested_by IS NULL OR delivery_reference IS NULL OR delivery_sha256 IS NULL OR delivery_sha256 !~ '^[0-9a-f]{64}$'))
      AND has_function_privilege('agenciador_runtime','agency.confirm_delivery(uuid,text,text)','EXECUTE')
      AND has_function_privilege('agenciador_runtime','agency.migration_history_matches(jsonb)','EXECUTE')
      AND NOT has_table_privilege('agenciador_runtime','agency.schema_migrations','SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
      AND NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='agency' AND c.relkind='r' AND has_table_privilege('agenciador_runtime',c.oid,'INSERT,UPDATE,DELETE,TRUNCATE'))"""

def source_guard():
    query = """SELECT current_setting('server_version_num')::int/10000=19
      AND current_user='agenciador_backup_login'
      AND NOT (SELECT rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb FROM pg_roles WHERE rolname=current_user)
      AND (SELECT count(*)=9 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='agency' AND c.relkind='r' AND c.relrowsecurity AND c.relforcerowsecurity
      AND has_table_privilege(current_user,c.oid,'SELECT')
      AND NOT has_table_privilege(current_user,c.oid,'INSERT,UPDATE,DELETE,TRUNCATE'))
      AND (SELECT count(*)=9 FROM pg_policies WHERE schemaname='agency' AND policyname='backup_snapshot_read'
      AND roles=ARRAY[current_user::name] AND cmd='SELECT' AND qual='true' AND permissive='PERMISSIVE')
      AND NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='agency' AND permissive='RESTRICTIVE');"""
    if PROFILE_VERSION==2: query=query.rstrip(';').replace('count(*)=9','count(*)=10')+p2_source_guard()+';'
    return query

def schema_guard():
    query = """SELECT (SELECT count(*)=9 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='agency' AND c.relkind='r' AND c.relrowsecurity AND c.relforcerowsecurity)
      AND (SELECT count(*)=2 FROM pg_trigger WHERE NOT tgisinternal AND tgenabled='O' AND tgname IN ('receipts_append_only','reversals_append_only') AND tgrelid IN ('agency.commission_receipts'::regclass,'agency.commission_reversals'::regclass))
      AND NOT has_table_privilege('agenciador_runtime','agency.commission_receipts','SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
      AND NOT has_table_privilege('agenciador_runtime','agency.commission_reversals','SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
      AND NOT has_table_privilege('agenciador_runtime','agency.commission_ledger','SELECT')
      AND NOT has_function_privilege('agenciador_runtime','agency.reverse_commission_receipt(uuid,text,timestamptz)','EXECUTE')
      AND NOT EXISTS (SELECT 1 FROM agency.freights f LEFT JOIN
      (SELECT freight_id,sum(signed_cents) AS total FROM agency.commission_ledger GROUP BY freight_id) l ON l.freight_id=f.id
      WHERE f.received_cents<>coalesce(l.total,0));"""
    if PROFILE_VERSION==2:
        query=query.rstrip(";").replace("count(*)=9","count(*)=10").replace("AND NOT has_function_privilege('agenciador_runtime','agency.reverse_commission_receipt(uuid,text,timestamptz)','EXECUTE')","AND has_function_privilege('agenciador_runtime','agency.reverse_commission_receipt(uuid,text,timestamptz)','EXECUTE')")+p2_restore_guard()+";"
    return query

def b2_binding():
    require(env("AGENCY_B2_BUCKET")==BUCKET and env("AGENCY_B2_BUCKET_ID")==BUCKET_ID
            and env("AGENCY_B2_PREFIX")==PREFIX and env("AGENCY_B2_REGION")=="us-east-005"
            and env("AGENCY_B2_ENDPOINT")==ENDPOINT,"B2_BINDING_REJECTED")

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None

def b2_json(url, authorization, body=None):
    req=urllib.request.Request(url,headers={"Authorization":authorization,"Content-Type":"application/json"},
                               data=None if body is None else json.dumps(body).encode())
    opener=urllib.request.build_opener(urllib.request.ProxyHandler({}),NoRedirect(),
                                       urllib.request.HTTPSHandler(context=ssl.create_default_context()))
    try:
        with opener.open(req,timeout=20) as response:
            return json.loads(response.read(1024*1024))
    except urllib.error.HTTPError as e:
        raise ValueError("B2_HTTP_"+str(e.code)) from None

def attest_b2(mode):
    b2_binding()
    auth=base64.b64encode((env("AWS_ACCESS_KEY_ID")+":"+env("AWS_SECRET_ACCESS_KEY")).encode()).decode()
    result=b2_json("https://api.backblazeb2.com/b2api/v4/b2_authorize_account","Basic "+auth)
    api=result["apiInfo"]["storageApi"]
    allowed=api["allowed"]
    require(api["s3ApiUrl"]==ENDPOINT and allowed["buckets"]==[{"id":BUCKET_ID,"name":BUCKET}]
            and allowed["namePrefix"]==PREFIX,"B2_KEY_SCOPE_REJECTED")
    common={"listBuckets","readBucketRetentions"}
    required=common|({"writeFiles","writeFileRetentions"} if mode=="backup" else {"readFiles","readFileRetentions"})
    caps=set(allowed["capabilities"])
    require(required<=caps<=required|{"readBuckets","listFiles","readBucketEncryption"},"B2_KEY_CAPABILITIES_REJECTED")
    url=api["apiUrl"]
    require(re.fullmatch(r"https://api[0-9]+\.backblazeb2\.com",url),"B2_API_HOST_REJECTED")
    buckets=b2_json(url+"/b2api/v4/b2_list_buckets",result["authorizationToken"],
                    {"accountId":result["accountId"],"bucketId":BUCKET_ID})["buckets"]
    require(len(buckets)==1 and buckets[0]["bucketId"]==BUCKET_ID and buckets[0]["bucketName"]==BUCKET
            and buckets[0]["bucketType"]=="allPrivate","B2_BUCKET_PRIVACY_REJECTED")
    lock=buckets[0]["fileLockConfiguration"]
    require(lock["isClientAuthorizedToRead"] is True and lock["value"]["isFileLockEnabled"] is True,"B2_OBJECT_LOCK_REJECTED")
    print("PASS_B2_KEY_SCOPE_PRIVATE_BUCKET_OBJECT_LOCK",mode)

def aws(op, args):
    b2_binding()
    require(op in ("put-object","get-object","get-object-retention"),"B2_OPERATION_REJECTED")
    # No plaintext directories are mounted; only the exact ciphertext file.
    args=list(args)
    mounts=[]
    if op in ("put-object","get-object"):
        i=args.index("--body")+1 if op=="put-object" else len(args)-1
        path=pathlib.Path(args[i]).resolve()
        if op=="get-object": path.touch(mode=0o600,exist_ok=False)
        require(path.is_file() and path.name=="agency.tar.age","CIPHERTEXT_PATH_REJECTED")
        mounts=["--mount","type=bind,source="+str(path)+",target=/custody.age"+(",readonly" if op=="put-object" else "")]
        args[i]="/custody.age"
    child={k:env(k) for k in ("AWS_ACCESS_KEY_ID","AWS_SECRET_ACCESS_KEY")}
    child.update(AWS_REQUEST_CHECKSUM_CALCULATION="WHEN_REQUIRED",AWS_RESPONSE_CHECKSUM_VALIDATION="WHEN_REQUIRED",
                 AWS_EC2_METADATA_DISABLED="true",AWS_PAGER="",HOME="/tmp")
    command=["docker","run","--rm","--platform","linux/amd64","--read-only","--tmpfs","/tmp:rw,noexec,nosuid,size=64m",
             "--cap-drop","ALL","--security-opt","no-new-privileges","--user",str(os.getuid())+":"+str(os.getgid()),
             *sum((["-e",k] for k in child),[]),*mounts,AWS_IMAGE,"--no-cli-pager","--endpoint-url",ENDPOINT,
             "--region","us-east-005","--output","json","s3api",op,*args]
    return json.loads(call(command,child_env={**os.environ,**child}) or b"{}")

def output(**values):
    with open(env("GITHUB_OUTPUT"),"a") as f:
        for k,v in values.items():
            require("\n" not in str(v) and "\r" not in str(v),"INVALID_OUTPUT")
            f.write(f"{k}={v}\n")

def verify_context():
    require(env("GITHUB_REPOSITORY")=="alexoaraujo/sistema-agenciador"
            and env("GITHUB_EVENT_NAME")=="workflow_dispatch" and env("GITHUB_REF")=="refs/heads/main"
            and env("GITHUB_SHA")==env("APPROVED_SHA")
            and re.fullmatch("[0-9a-f]{40}",env("APPROVED_SHA")), "UNTRUSTED_EXECUTOR")

def object_key():
    run,attempt=env("GITHUB_RUN_ID"),env("GITHUB_RUN_ATTEMPT")
    require(run.isdigit() and attempt.isdigit(),"INVALID_RUN")
    return PREFIX+("p2/" if PROFILE_VERSION==2 else "")+env("GITHUB_SHA")+"/"+run+"-"+attempt+"/agency.tar.age"

def require_audited_toolchain():
    global PG_IMAGE
    import shutil
    image=env("AGENCY_PG_IMAGE_ID")
    require(re.fullmatch(r"sha256:[0-9a-f]{64}",image),"INVALID_AUDITED_IMAGE_ID")
    require(call(["docker","image","inspect","--format","{{.Id}} {{.Os}}/{{.Architecture}}",image]).decode().strip()==image+" linux/amd64","AUDITED_IMAGE_MISMATCH")
    executable=shutil.which("age")
    require(executable and sha(pathlib.Path(executable))==env("AGENCY_AGE_SHA256"),"AUDITED_AGE_MISMATCH")
    PG_IMAGE=image

def backup(tmp):
    attest_b2("backup")
    cfg=pg_env(env("AGENCY_BACKUP_DATABASE_URL"),SOURCE_HOST,"agenciador_db","agenciador_backup_login")
    recipient=env("AGENCY_BACKUP_RECIPIENT_PUBLIC_KEY").strip()
    require(re.fullmatch(r"age1[0-9a-z]{58}",recipient),"AGE_RECIPIENT_REQUIRED")
    days=env("AGENCY_B2_RETENTION_DAYS")
    require(days.isdigit() and 1<=int(days)<=90,"RETENTION_APPROVAL_REQUIRED")
    args,child=pg_command(cfg,["psql","-XqAt","-v","ON_ERROR_STOP=1"])
    with subprocess.Popen(args,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True,env=child) as session:
        def query(sql):
            session.stdin.write(sql+"\n"); session.stdin.flush()
            line=session.stdout.readline().strip()
            require(bool(line),"SNAPSHOT_SESSION_FAILED")
            return line
        try:
            session.stdin.write("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;\nSET LOCAL timezone='UTC';\n")
            require(query(source_guard())=="t","SOURCE_PRIVILEGES_OR_RLS_REJECTED")
            snap=query("SELECT pg_export_snapshot();")
            require(re.fullmatch("[0-9A-Fa-f-]+",snap),"INVALID_SNAPSHOT")
            manifest=json.loads(query(baseline_sql()))
            require(set(manifest)==set(TABLES),"BASELINE_INCOMPLETE")
            dump=tmp/"agency.dump"
            args,child=pg_command(cfg,["pg_dump","--format=custom","--schema=agency","--enable-row-security","--snapshot="+snap])
            with dump.open("wb") as f: call(args,output=f,child_env=child)
        finally:
            try:
                session.stdin.write("ROLLBACK;\n\\q\n");session.stdin.flush()
            except BrokenPipeError: pass
            session.wait(timeout=20)
            require(session.returncode==0,"SNAPSHOT_SESSION_EXIT_FAILED")
    require(dump.stat().st_size>0,"EMPTY_DUMP")
    meta={"schema":PROFILE_VERSION,"sha":env("GITHUB_SHA"),"source_host":SOURCE_HOST,"dump_sha256":sha(dump),"tables":manifest}
    (tmp/"manifest.json").write_text(json.dumps(meta,sort_keys=True))
    bundle=tmp/"agency.tar"
    with tarfile.open(bundle,"w") as tar:
        for name in ("agency.dump","manifest.json"): tar.add(tmp/name,arcname=name)
    cipher=tmp/"agency.tar.age"
    call(["age","-r",recipient,"-o",str(cipher),str(bundle)])
    digest=sha(cipher)
    retention=(datetime.datetime.now(datetime.timezone.utc)+datetime.timedelta(days=int(days))).isoformat()
    with cipher.open("rb") as f:
        md5=base64.b64encode(hashlib.file_digest(f,lambda: hashlib.md5(usedforsecurity=False)).digest()).decode()
    result=aws("put-object",["--bucket",BUCKET,"--key",object_key(),"--body",str(cipher),
        "--content-md5",md5,"--object-lock-mode","COMPLIANCE","--object-lock-retain-until-date",retention])
    version=result.get("VersionId","")
    require(bool(version) and version!="null","B2_VERSION_MISSING")
    output(key=object_key(),version=version,fingerprint=digest,writer_id_hash=hashlib.sha256(env("AWS_ACCESS_KEY_ID").encode()).hexdigest())
    print("PASS_ENCRYPTED_B2_UPLOAD_VERSIONED",digest)

def readback(tmp):
    attest_b2("readback")
    key,version,digest=env("BACKUP_KEY"),env("BACKUP_VERSION"),env("BACKUP_FINGERPRINT")
    require(key==object_key() and re.fullmatch("[0-9a-f]{64}",digest),"INVALID_BACKUP_REFERENCE")
    require(hashlib.sha256(env("AWS_ACCESS_KEY_ID").encode()).hexdigest()!=env("WRITER_ID_HASH"),"B2_CREDENTIAL_REUSE")
    ref=["--bucket",BUCKET,"--key",key,"--version-id",version]
    target=tmp/"agency.tar.age"
    meta=aws("get-object",[*ref,str(target)])
    require(meta.get("VersionId")==version and sha(target)==digest,"B2_READBACK_MISMATCH")
    retention=aws("get-object-retention",ref).get("Retention",{})
    require(retention.get("Mode")=="COMPLIANCE" and datetime.datetime.fromisoformat(retention["RetainUntilDate"].replace("Z","+00:00"))>datetime.datetime.now(datetime.timezone.utc),"B2_RETENTION_NOT_VERIFIED")
    output(reader_id_hash=hashlib.sha256(env("AWS_ACCESS_KEY_ID").encode()).hexdigest())
    print("PASS_INDEPENDENT_B2_READBACK_SHA256_COMPLIANCE",digest)

def unpack(bundle,tmp):
    with tarfile.open(bundle,"r:") as tar:
        members=tar.getmembers()
        require(len(members)==2 and {m.name for m in members}=={"agency.dump","manifest.json"}
                and all(m.isfile() for m in members),"INVALID_BUNDLE")
        for m in members:
            with tar.extractfile(m) as src, (tmp/m.name).open("wb") as dst:
                while chunk:=src.read(1024*1024): dst.write(chunk)

def restore(tmp):
    # A third, independent read-only B2 key downloads the exact immutable version.
    attest_b2("readback")
    key,version,digest=env("BACKUP_KEY"),env("BACKUP_VERSION"),env("BACKUP_FINGERPRINT")
    require(key==object_key() and re.fullmatch("[0-9a-f]{64}",digest),"INVALID_RESTORE_BACKUP_REFERENCE")
    restore_id_hash=hashlib.sha256(env("AWS_ACCESS_KEY_ID").encode()).hexdigest()
    require(restore_id_hash not in (env("WRITER_ID_HASH"),env("READER_ID_HASH")),"B2_RESTORE_CREDENTIAL_REUSE")
    ref=["--bucket",BUCKET,"--key",key,"--version-id",version]
    cipher=tmp/"agency.tar.age"
    meta=aws("get-object",[*ref,str(cipher)])
    require(meta.get("VersionId")==version and sha(cipher)==digest,"RESTORE_CIPHERTEXT_MISMATCH")
    retention=aws("get-object-retention",ref).get("Retention",{})
    require(retention.get("Mode")=="COMPLIANCE" and datetime.datetime.fromisoformat(retention["RetainUntilDate"].replace("Z","+00:00"))>datetime.datetime.now(datetime.timezone.utc),"RESTORE_B2_RETENTION_NOT_VERIFIED")
    print("PASS_THIRD_B2_READ_KEY_VERSION_FINGERPRINT_COMPLIANCE")
    identity=tmp/"identity.txt";identity.write_text(env("AGENCY_BACKUP_DECRYPTION_KEY").strip()+"\n")
    require(re.fullmatch(r"AGE-SECRET-KEY-1[0-9A-Z]+\n",identity.read_text()),"AGE_IDENTITY_REQUIRED")
    bundle=tmp/"agency.tar"
    call(["age","-d","-i",str(identity),"-o",str(bundle),str(cipher)])
    unpack(bundle,tmp)
    meta=json.loads((tmp/"manifest.json").read_text())
    require(meta["schema"]==PROFILE_VERSION and meta["sha"]==env("GITHUB_SHA") and meta["source_host"]==SOURCE_HOST
            and meta["dump_sha256"]==sha(tmp/"agency.dump") and set(meta["tables"])==set(TABLES),"RESTORE_MANIFEST_MISMATCH")
    # Check the reserved Neon target remains empty. No privilege elevation or remote writes.
    cfg=pg_env(env("AGENCY_RESTORE_DATABASE_URL"),TARGET_HOST,"agenciador_restore_db","agenciador_restore_login")
    empty="SELECT current_setting('server_version_num')::int/10000=19 AND NOT EXISTS(SELECT 1 FROM pg_namespace WHERE nspname='agency') AND NOT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname NOT LIKE 'pg_toast%' AND n.nspname NOT LIKE 'pg_temp%' AND c.relkind IN ('r','p','v','m','S','f'));"
    require(psql(cfg,empty)=="t","NEON_TARGET_NOT_EMPTY")
    # Independent fresh cluster, with no network and no source role passwords.
    name="agency-recovery-"+uuid.uuid4().hex
    try:
        call(["docker","run","--pull=never","-d","--name",name,"--network","none","-e","POSTGRES_HOST_AUTH_METHOD=trust","-e","POSTGRES_DB=agenciador_restore_db",PG_IMAGE])
        import time
        for _ in range(60):
            if subprocess.run(["docker","exec",name,"pg_isready","-h","127.0.0.1","-U","postgres","-d","agenciador_restore_db"],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL).returncode==0: break
            time.sleep(1)
        else: raise ValueError("RESTORE_CLUSTER_NOT_READY")
        def local(sql):
            return call(["docker","exec","-i",name,"psql","-XqAt","-v","ON_ERROR_STOP=1","-U","postgres","-d","agenciador_restore_db"],data=sql.encode()).decode().strip()
        require(local("SELECT current_setting('server_version_num')::int/10000;")=="19","RESTORE_VERSION_MISMATCH")
        local("".join("CREATE ROLE "+r+" NOLOGIN NOINHERIT NOBYPASSRLS;" for r in ROLES))
        local("GRANT agenciador_runtime TO agenciador_runtime_login WITH INHERIT FALSE, SET TRUE;")
        local("GRANT agenciador_audit_reader TO agenciador_audit_login WITH INHERIT FALSE, SET TRUE;")
        local("GRANT agenciador_migrator TO agenciador_migrator_login WITH INHERIT FALSE, SET TRUE;")
        local("GRANT agenciador_owner TO agenciador_migrator WITH INHERIT FALSE, SET TRUE;")
        call(["docker","exec","-i",name,"pg_restore","-U","postgres","-d","agenciador_restore_db","--single-transaction","--exit-on-error"],data=(tmp/"agency.dump").read_bytes())
        require(json.loads(local("SET timezone='UTC';"+baseline_sql()))==meta["tables"],"RESTORED_DATA_MISMATCH")
        require(local(schema_guard())=="t","RESTORED_RLS_ACL_LEDGER_MISMATCH")
        require(local("SET ROLE agenciador_runtime; SELECT count(*) FROM agency.companies;")=="0","RESTORED_RUNTIME_NOT_DENIED")
        print("PASS_B2_PG19_INDEPENDENT_LOCAL_RESTORE_DATA_RLS_ACL_LEDGER")
    finally:
        # Remove only the unique container created by this run and its anonymous volumes.
        call(["docker","rm","-fv",name])
        require(not call(["docker","ps","-aq","--filter","name=^/"+name+"$"]).strip(),"RESTORE_CONTAINER_RESIDUE")
    require(psql(cfg,empty)=="t","NEON_TARGET_BASELINE_CHANGED")
    print("PASS_LOCAL_CONTAINER_CLEANUP_NEON_TARGET_UNCHANGED")
    print("NEON_REMOTE_RESTORE_NOT_EXECUTED")

def selftest():
    configure_p2_synthetic()
    require(PROFILE_VERSION == 2 and len(TABLES) == 10 and "schema_migrations" in TABLES,
            "SELFTEST_P2_PROFILE")
    source_sql = source_guard()
    restore_sql = schema_guard()
    for marker in ("array_agg(c.relname::text ORDER BY c.relname)", "agenciador_audit_reader",
                   "neon_superuser", "rolcanlogin", "schema_migrations"):
        require(marker in source_sql, "SELFTEST_P2_SOURCE_GUARD")
    for marker in ("delivery_evidence_immutable", "schema_migrations_append_only",
                   "audit_events_append_only", "freight_delivery_evidence",
                   "agency.confirm_delivery", "agency.migration_history_matches",
                   "has_table_privilege('agenciador_runtime'"):
        require(marker in restore_sql, "SELFTEST_P2_RESTORE_GUARD")
    print("PASS_P2_SOURCE_AND_RESTORE_GUARDS_SQL_CONTRACT")
    good="postgresql://agenciador_backup_login:synthetic@"+SOURCE_HOST+"/agenciador_db?sslmode=verify-full&channel_binding=require"
    for host,db,user in ((SOURCE_HOST,"agenciador_db","agenciador_backup_login"),
                         (TARGET_HOST,"agenciador_restore_db","agenciador_restore_login")):
        url="postgresql://"+user+":synthetic@"+host+"/"+db+"?sslmode=verify-full&channel_binding=require"
        cfg=pg_env(url,host,db,user)
        require(all(cfg[k]==v for k,v in {"PGSSLMODE":"verify-full","PGSSLROOTCERT":"system",
                "PGCHANNELBINDING":"require","PGGSSENCMODE":"disable","PGSSLMINPROTOCOLVERSION":"TLSv1.2"}.items()),"SELFTEST_TLS")
        for bad in (url.replace("&channel_binding=require",""),url+"&channel_binding=require",
                    url+"&sslmode=",url.replace("synthetic@","synthetic%0A@"),
                    url.replace("synthetic@","synthetic%00@"),url.replace(host,host.replace(".","-pooler.",1))):
            try: pg_env(bad,host,db,user)
            except ValueError: pass
            else: raise AssertionError("unsafe TLS URL accepted")
    for bad in (good.replace(SOURCE_HOST,TARGET_HOST),good.replace("verify-full","require"),good.replace("agenciador_backup_login","agenciador_db_owner"),good+"&options=x",good.replace("channel_binding=require","channel_binding=disable")):
        try: pg_env(bad,SOURCE_HOST,"agenciador_db","agenciador_backup_login")
        except ValueError: pass
        else: raise AssertionError("unsafe URL accepted")
    with tempfile.TemporaryDirectory() as d:
        tmp=pathlib.Path(d);(tmp/"agency.dump").write_bytes(b"synthetic");(tmp/"manifest.json").write_text("{}")
        with tarfile.open(tmp/"test.tar","w") as tar:
            for n in ("agency.dump","manifest.json"): tar.add(tmp/n,arcname=n)
        unpack(tmp/"test.tar",tmp)
        with tarfile.open(tmp/"bad.tar","w") as tar: tar.add(tmp/"agency.dump",arcname="../escape")
        try: unpack(tmp/"bad.tar",tmp)
        except ValueError: pass
        else: raise AssertionError("unsafe archive accepted")
    print("PASS_BACKUP_EXECUTOR_CONTRACT_SYNTHETIC")

if __name__=="__main__":
    os.umask(0o077)
    try:
        mode=sys.argv[1] if len(sys.argv)>1 else ""
        if mode=="selftest":
            selftest()
        else:
            raise ValueError("LEGACY_EXECUTOR_RETIRED")
    except Exception as e:
        # Never print command stderr, URL, key, data, or untrusted provider responses.
        print("BLOCKED_"+(str(e) if isinstance(e,ValueError) and re.fullmatch("[A-Z0-9_ -]+",str(e)) else type(e).__name__),file=sys.stderr)
        sys.exit(1)
