#!/usr/bin/env python3
"""P2 direct read-only PG19 attestation. No operational write, no credential output."""
import datetime as dt, hashlib, json, os, pathlib, re, ssl, subprocess, sys, urllib.parse, urllib.request

PROJECT="shiny-waterfall-35503890"
PRODUCTION="br-muddy-sound-b6kuslay"
ROOT=pathlib.Path(__file__).resolve().parents[2]
def require(ok,reason):
    if not ok: raise ValueError(reason)
def instant(s):
    require(bool(re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z",s)),"INVALID_LEASE")
    return dt.datetime.fromisoformat(s.replace("Z","+00:00"))
def binding(branch,endpoint,host,expires,now):
    require(re.fullmatch(r"br-[a-z0-9-]{8,60}",branch) and branch!=PRODUCTION,"BRANCH_REJECTED")
    require(re.fullmatch(r"ep-[a-z0-9-]{8,60}",endpoint),"ENDPOINT_REJECTED")
    require(host==endpoint+".c-2.sa-east-1.aws.neon.tech","HOST_REJECTED")
    require(dt.timedelta(minutes=5)<instant(expires)-now<=dt.timedelta(hours=24),"LEASE_REJECTED")
def config(url,host):
    p=urllib.parse.urlsplit(url)
    require(p.scheme in ("postgres","postgresql") and p.hostname==host and p.port in (None,5432)
        and p.path=="/agenciador_db" and p.username=="agenciador_runtime_login" and bool(p.password)
        and not p.fragment and urllib.parse.parse_qs(p.query,strict_parsing=True,keep_blank_values=True)
        =={"sslmode":["verify-full"],"channel_binding":["require"]},"URL_REJECTED")
    return dict(PGHOST=host,PGPORT="5432",PGDATABASE="agenciador_db",PGUSER="agenciador_runtime_login",
        PGPASSWORD=urllib.parse.unquote(p.password),PGSSLMODE="verify-full",PGSSLROOTCERT="system",
        PGCHANNELBINDING="require",PGCONNECT_TIMEOUT="15")
def normalize_runtime_url(url,host):
    p=urllib.parse.urlsplit(url)
    pooler_host=host.replace(".c-","-pooler.c-",1)
    require(p.scheme in ("postgres","postgresql"),"URL_SCHEME_REJECTED")
    require(p.hostname in (host,pooler_host),"URL_HOST_REJECTED")
    require(p.port in (None,5432) and p.path=="/agenciador_db"
        and p.username=="agenciador_runtime_login" and bool(p.password)
        and not p.fragment,"URL_IDENTITY_REJECTED")
    q=urllib.parse.parse_qs(p.query,strict_parsing=True,keep_blank_values=True)
    require(set(q)=={"sslmode","channel_binding"} and q["sslmode"] in (["require"],["verify-full"])
        and q["channel_binding"]==["require"],"URL_TLS_PARAMETERS_REJECTED")
    authority=p.netloc.rsplit("@",1)
    require(len(authority)==2,"URL_AUTHORITY_REJECTED")
    direct=urllib.parse.urlunsplit((p.scheme,authority[0]+"@"+host,p.path,
        urllib.parse.urlencode({"sslmode":"verify-full","channel_binding":"require"}),""))
    config(direct,host)
    return direct

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args): return None
def read_neon(path,token):
    req=urllib.request.Request("https://console.neon.tech/api/v2/projects/"+PROJECT+path,
        headers={"Authorization":"Bearer "+token,"Accept":"application/json"})
    opener=urllib.request.build_opener(urllib.request.ProxyHandler({}),NoRedirect(),
        urllib.request.HTTPSHandler(context=ssl.create_default_context()))
    with opener.open(req,timeout=15) as r: return json.loads(r.read(1024*1024))
def attest(branch,endpoint,host,expires,token):
    b=read_neon("/branches/"+branch,token)["branch"]
    require(b["id"]==branch and b["project_id"]==PROJECT and b["parent_id"]==PRODUCTION
        and b["default"] is False and b["name"].startswith("peos-p2-")
        and b["current_state"]=="ready" and instant(b["expires_at"])==instant(expires),"BRANCH_READBACK_REJECTED")
    e=read_neon("/endpoints/"+endpoint,token)["endpoint"]
    require(e["id"]==endpoint and e["branch_id"]==branch and e["project_id"]==PROJECT
        and e["host"]==host and e["type"]=="read_write" and e["disabled"] is False,"ENDPOINT_READBACK_REJECTED")
def manifest():
    m=json.loads((ROOT/"db/migrations.sha256.json").read_text())
    require(list(m)==[f"{i:04}" for i in range(1,8)],"MANIFEST_REJECTED")
    for v,e in m.items():
        require(re.fullmatch(r"db/migrations/"+v+r"_[a-z0-9_]+\.sql",e["file"])
            and hashlib.sha256((ROOT/e["file"]).read_bytes()).hexdigest()==e["sha256"],"MANIFEST_HASH_REJECTED")
    return {v:e["sha256"] for v,e in m.items()}
def run():
    env=os.environ
    require(env.get("GITHUB_REPOSITORY")=="alexoaraujo/sistema-agenciador"
        and env.get("GITHUB_EVENT_NAME")=="workflow_dispatch" and env.get("GITHUB_REF")=="refs/heads/main"
        and re.fullmatch(r"[0-9a-f]{40}",env.get("GITHUB_SHA",""))
        and env.get("APPROVED_SHA")==env["GITHUB_SHA"],"CONTEXT_REJECTED")
    branch,endpoint,host,expires=(env[k] for k in ("AGENCY_P2_BRANCH_ID","AGENCY_P2_ENDPOINT_ID","AGENCY_P2_DB_HOST","AGENCY_P2_LEASE_EXPIRES_AT"))
    binding(branch,endpoint,host,expires,dt.datetime.now(dt.timezone.utc))
    attest(branch,endpoint,host,expires,env["AGENCY_P2_NEON_METADATA_TOKEN"])
    cfg=config(env["AGENCY_P2_RUNTIME_DATABASE_URL"],host)
    image=env["AGENCY_PG_IMAGE_ID"]
    require(re.fullmatch(r"sha256:[0-9a-f]{64}",image),"IMAGE_REJECTED")
    observed=subprocess.check_output(["docker","image","inspect","--format","{{.Id}} {{.Os}}/{{.Architecture}}",image],timeout=15).decode().strip()
    require(observed==image+" linux/amd64","IMAGE_REJECTED")
    expected=json.dumps(manifest(),sort_keys=True)
    query="""BEGIN READ ONLY;
SET LOCAL statement_timeout='15s';
SET LOCAL ROLE agenciador_runtime;
SELECT session_user='agenciador_runtime_login' AND current_user='agenciador_runtime'
 AND current_database()='agenciador_db' AND current_setting('server_version_num')::int/10000=19
 AND coalesce((SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()),false)
 AND NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN (current_user,session_user) AND (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication OR rolinherit))
 AND NOT EXISTS(SELECT 1 FROM pg_roles r WHERE r.rolname IN ('agenciador_owner','agenciador_migrator','agenciador_audit_reader','neon_superuser') AND pg_has_role(session_user,r.oid,'MEMBER'))
 AND pg_has_role(session_user,'agenciador_runtime','SET')
 AND NOT agency.is_owner()
 AND (SELECT count(*) FROM agency.companies)=0
 AND (SELECT count(*)=10 AND bool_and(c.relrowsecurity AND c.relforcerowsecurity AND NOT has_table_privilege(current_user,c.oid,'INSERT,UPDATE,DELETE,TRUNCATE')) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='agency' AND c.relkind='r')
 AND NOT has_table_privilege(current_user,'agency.schema_migrations','SELECT')
 AND agency.migration_history_matches('"""+expected+"""'::jsonb);
ROLLBACK;"""
    # Only the runtime credential crosses into the disposable libpq client.
    child=subprocess.run(["docker","run","--pull=never","--rm","-i",*sum((["-e",k] for k in cfg),[]),image,
        "psql","-XqAt","-v","ON_ERROR_STOP=1"],input=query.encode(),capture_output=True,timeout=45,env={**os.environ,**cfg})
    require(child.returncode==0 and child.stdout.strip()==b"t","TLS_OR_CATALOG_REJECTED")
    attest(branch,endpoint,host,expires,env["AGENCY_P2_NEON_METADATA_TOKEN"])
    print("PASS_P2_DIRECT_TLS_PG19_RUNTIME_RLS_MANIFEST_READ_ONLY")
def selftest():
    now=dt.datetime(2026,11,30,12,tzinfo=dt.timezone.utc)
    b,e="br-synthetic-123","ep-synthetic-123"
    h=e+".c-2.sa-east-1.aws.neon.tech"; expiry="2026-11-30T13:00:00Z"
    binding(b,e,h,expiry,now)
    url="postgresql://agenciador_runtime_login:synthetic@"+h+"/agenciador_db?sslmode=verify-full&channel_binding=require"
    require(config(url,h)["PGSSLROOTCERT"]=="system","SELFTEST")
    pooled="postgresql://agenciador_runtime_login:synthetic@"+h.replace(".c-","-pooler.c-",1)+"/agenciador_db?channel_binding=require&sslmode=require"
    direct=normalize_runtime_url(pooled,h)
    require(config(direct,h)["PGSSLMODE"]=="verify-full" and "@"+h+"/" in direct,"POOLER_NORMALIZATION_FAILED")
    require(normalize_runtime_url(url,h)==url,"DIRECT_URL_CHANGED")
    for bad in (url.replace("verify-full","require"),url.replace(e,e+"-pooler"),url+"&options=x",url.replace("agenciador_runtime_login","agenciador_owner"),url.replace("&channel_binding=require","")):
        try: config(bad,h)
        except ValueError: continue
        raise ValueError("UNSAFE_URL_ACCEPTED")
    for args in ((PRODUCTION,e,h,expiry,now),(b,e,h,"2026-11-30T11:00:00Z",now),(b,e,h+"-pooler",expiry,now)):
        try: binding(*args)
        except ValueError: continue
        raise ValueError("UNSAFE_LEASE_ACCEPTED")
    manifest()
    print("PASS_P2_DIRECT_RUNTIME_BINDING_SYNTHETIC")
if __name__=="__main__":
    try:
        require(len(sys.argv)==2 and sys.argv[1] in ("selftest","probe"),"INVALID_MODE")
        (selftest if sys.argv[1]=="selftest" else run)()
    except Exception:
        print("BLOCKED_P2_RUNTIME_PREFLIGHT",file=sys.stderr)
        sys.exit(1)
