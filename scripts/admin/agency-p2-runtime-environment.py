#!/usr/bin/env python3
"""Operator-local administration for AGENCY-P2-Runtime-Preflight.
No workflow dispatch, no database writes, no secret disclosure.
"""
import argparse, datetime as dt, getpass, importlib.util, json, pathlib, re, subprocess, sys, urllib.parse, warnings
REPO="alexoaraujo/sistema-agenciador"
ENV="AGENCY-P2-Runtime-Preflight"
API="repos/"+REPO
PATH=API+"/environments/"+ENV
VARS=("AGENCY_P2_BRANCH_ID","AGENCY_P2_ENDPOINT_ID","AGENCY_P2_DB_HOST","AGENCY_P2_LEASE_EXPIRES_AT")
SECRETS=("AGENCY_P2_RUNTIME_DATABASE_URL","AGENCY_P2_NEON_METADATA_TOKEN")
spec=importlib.util.spec_from_file_location("probe",pathlib.Path(__file__).resolve().parents[1]/"validation/agency-p2-runtime.py")
probe=importlib.util.module_from_spec(spec)
sys.modules[spec.name]=probe
spec.loader.exec_module(probe)
def require(ok,code):
    if not ok: raise ValueError(code)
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
    probe.config(direct,host)
    return direct


def gh(*args,stdin=None):
    p=subprocess.run(["gh",*args],input=stdin,text=True,capture_output=True,timeout=45)
    require(p.returncode==0,"GITHUB_CLI_FAILED")
    return p.stdout
def api(path,method="GET",payload=None,paginate=False):
    args=["api","--hostname","github.com","--method",method]
    if paginate: args.extend(["--paginate","--slurp"])
    if payload is not None: args.extend(["--input","-"])
    out=gh(*args,path,stdin=None if payload is None else json.dumps(payload))
    return json.loads(out) if out.strip() else None
def pages(path,key):
    rows=api(path+"?per_page=100",paginate=True)
    require(isinstance(rows,list),"PAGINATION_REJECTED")
    entries=[x for page in rows for x in page[key]]
    if rows and "total_count" in rows[0]:
        require(len(entries)==rows[0]["total_count"],"INCOMPLETE_READBACK")
    return entries
def operator():
    u=api("user")
    require(u["login"]=="alexoaraujo" and isinstance(u["id"],int),"WRONG_OPERATOR")
    require(api(API)["permissions"]["admin"] is True,"ADMIN_REQUIRED")
    return u["id"]
def policy_ok(data,branches,uid):
    rules=[r for r in data.get("protection_rules",[]) if r.get("type")=="required_reviewers"]
    return (data.get("can_admins_bypass") is False
        and data.get("deployment_branch_policy")=={"protected_branches":False,"custom_branch_policies":True}
        and len(rules)==1 and rules[0].get("prevent_self_review") is False
        and len(rules[0].get("reviewers",[]))==1
        and rules[0]["reviewers"][0].get("type")=="User"
        and rules[0]["reviewers"][0].get("reviewer",{}).get("id")==uid
        and len(branches)==1 and branches[0].get("name")=="main" and branches[0].get("type")=="branch")
def verify_policy(uid):
    require(policy_ok(api(PATH),pages(PATH+"/deployment-branch-policies","branch_policies"),uid),"ENVIRONMENT_POLICY_REJECTED")
def configure(uid):
    api(PATH,"PUT",{"wait_timer":0,"reviewers":[{"type":"User","id":uid}],
        "prevent_self_review":False,"can_admins_bypass":False,
        "deployment_branch_policy":{"protected_branches":False,"custom_branch_policies":True}})
    keep=False
    for row in pages(PATH+"/deployment-branch-policies","branch_policies"):
        if row.get("name")=="main" and row.get("type")=="branch" and not keep: keep=True
        else:
            require(isinstance(row["id"],int),"BRANCH_POLICY_ID_REJECTED")
            api(PATH+"/deployment-branch-policies/"+str(row["id"]),"DELETE")
    if not keep: api(PATH+"/deployment-branch-policies","POST",{"name":"main","type":"branch"})
    verify_policy(uid)
def values(args):
    data=dict(zip(VARS,[args.branch,args.endpoint,args.host,args.expires]))
    require(all(data.values()),"LEASE_ARGUMENTS_REQUIRED")
    probe.binding(*data.values(),dt.datetime.now(dt.timezone.utc))
    return data
def readback(uid,data):
    verify_policy(uid)
    actual={x["name"]:x["value"] for x in pages(PATH+"/variables","variables")}
    require(all(actual.get(k)==v for k,v in data.items()),"VARIABLE_READBACK_MISMATCH")
    names={x["name"] for x in pages(PATH+"/secrets","secrets")}
    require(set(SECRETS).issubset(names),"SECRET_NAMES_MISSING")
    print("PASS_P2_ENVIRONMENT_POLICY_VARIABLES_AND_SECRET_NAMES")
    print("NOTE_SECRET_VALUES_AND_DIRECT_TLS_NOT_ATTESTED")
def selftest():
    uid=123
    data={"can_admins_bypass":False,"deployment_branch_policy":{"protected_branches":False,"custom_branch_policies":True},
        "protection_rules":[{"type":"required_reviewers","prevent_self_review":False,"reviewers":[{"type":"User","reviewer":{"id":uid}}]}]}
    branches=[{"name":"main","type":"branch"}]
    require(policy_ok(data,branches,uid),"SELFTEST_VALID_POLICY")
    require(not policy_ok(data,[{"name":"main","type":"tag"}],uid),"SELFTEST_TAG_ACCEPTED")
    require(not policy_ok(data,branches+[{"name":"*","type":"branch"}],uid),"SELFTEST_WILDCARD_ACCEPTED")
    require(not policy_ok({**data,"can_admins_bypass":True},branches,uid),"SELFTEST_BYPASS_ACCEPTED")
    require(not policy_ok(data,branches,124),"SELFTEST_WRONG_REVIEWER")
    probe.selftest()
    host="ep-synthetic-123.c-2.sa-east-1.aws.neon.tech"
    direct="postgresql://agenciador_runtime_login:synthetic@"+host+"/agenciador_db?sslmode=verify-full&channel_binding=require"
    pooled=direct.replace(".c-","-pooler.c-",1).replace("sslmode=verify-full","sslmode=require")
    require(normalize_runtime_url(direct,host)==direct,"SELFTEST_DIRECT_URL")
    require(normalize_runtime_url(pooled,host)==direct,"SELFTEST_POOLED_URL")
    for bad in (pooled.replace("-pooler.c-","-wrong.c-"),pooled.replace("channel_binding=require","channel_binding=disable"),pooled.replace("agenciador_runtime_login","agenciador_owner"),pooled+"#fragment",pooled.replace("synthetic@","synthetic%0A@")):
        try: normalize_runtime_url(bad,host)
        except ValueError: continue
        raise ValueError("SELFTEST_UNSAFE_URL_ACCEPTED")
    print("PASS_P2_ENVIRONMENT_ADMIN_SELFTEST")
CURRENT_STAGE="START"
def main():
    global CURRENT_STAGE
    p=argparse.ArgumentParser()
    p.add_argument("mode",choices=["selftest","plan","verify","apply"])
    for name in ("branch","endpoint","host","expires"): p.add_argument("--"+name)
    args=p.parse_args()
    if args.mode=="selftest": selftest(); return
    if args.mode=="plan":
        print(ENV, "main-only, reviewer alexoaraujo, self-review permitted, no bypass")
        print("\n".join(VARS+SECRETS)); return
    CURRENT_STAGE="LEASE_AND_ARGUMENT_VALIDATION"
    data=values(args)
    CURRENT_STAGE="GITHUB_OPERATOR_AUTHORIZATION"
    uid=operator()
    if args.mode=="verify":
        CURRENT_STAGE="ENVIRONMENT_READBACK"
        readback(uid,data); return
    require(sys.stdin.isatty(),"INTERACTIVE_TERMINAL_REQUIRED")
    warnings.simplefilter("error",getpass.GetPassWarning)
    CURRENT_STAGE="NEON_METADATA_CREDENTIAL_INPUT"
    token=getpass.getpass("Dedicated Neon metadata token (hidden): ")
    require(bool(token.strip()) and token==token.strip(),"TOKEN_REQUIRED")
    probe.attest(*data.values(),token)
    CURRENT_STAGE="RUNTIME_CONNECTION_INPUT"
    supplied=getpass.getpass("Neon runtime connection string (direct or pooled, hidden): ")
    url=normalize_runtime_url(supplied,data[VARS[2]])
    require(input("Type APPLY P2 ENVIRONMENT: ")=="APPLY P2 ENVIRONMENT","NOT_CONFIRMED")
    CURRENT_STAGE="PRE_WRITE_LEASE_RECHECK"
    probe.binding(*data.values(),dt.datetime.now(dt.timezone.utc))
    CURRENT_STAGE="ENVIRONMENT_POLICY_CONFIGURATION"
    configure(uid)
    CURRENT_STAGE="ENVIRONMENT_VARIABLE_WRITES"
    for k,v in data.items(): gh("variable","set",k,"--repo",REPO,"--env",ENV,"--body",v)
    CURRENT_STAGE="PRE_SECRET_POLICY_AND_LEASE_RECHECK"
    verify_policy(uid)
    probe.binding(*data.values(),dt.datetime.now(dt.timezone.utc))
    probe.attest(*data.values(),token)
    CURRENT_STAGE="RUNTIME_SECRET_WRITE"
    gh("secret","set",SECRETS[0],"--repo",REPO,"--env",ENV,stdin=url)
    CURRENT_STAGE="METADATA_SECRET_WRITE"
    gh("secret","set",SECRETS[1],"--repo",REPO,"--env",ENV,stdin=token)
    CURRENT_STAGE="FINAL_ENVIRONMENT_READBACK"
    readback(uid,data)
if __name__=="__main__":
    try: main()
    except Exception as exc:
        code=str(exc)
        if not re.fullmatch(r"[A-Z0-9_]{1,80}",code): code=type(exc).__name__.upper()
        partial="possible" if CURRENT_STAGE in ("ENVIRONMENT_POLICY_CONFIGURATION","ENVIRONMENT_VARIABLE_WRITES","PRE_SECRET_POLICY_AND_LEASE_RECHECK","RUNTIME_SECRET_WRITE","METADATA_SECRET_WRITE","FINAL_ENVIRONMENT_READBACK") else "not_started"
        print("BLOCKED_P2_ENVIRONMENT_ADMIN stage="+CURRENT_STAGE+" code="+code+" partial_changes="+partial,file=sys.stderr)
        sys.exit(1)
