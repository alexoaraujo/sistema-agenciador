#!/usr/bin/env python3
"""Post-merge read-only advisory-lock probe; reuse reviewed client after fresh metadata binding."""
import datetime as dt
import importlib.util
import os
import pathlib
import re
import sys

def load(name, filename):
    spec = importlib.util.spec_from_file_location(name, pathlib.Path(__file__).with_name(filename))
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module

runtime = load("postmerge_runtime", "agency-p2-runtime.py")
concurrency = load("postmerge_concurrency", "agency-neon-concurrency.py")

def context(e):
    runtime.require(e.get("GITHUB_REPOSITORY") == "alexoaraujo/sistema-agenciador"
                    and e.get("GITHUB_EVENT_NAME") == "workflow_dispatch"
                    and e.get("GITHUB_REF") == "refs/heads/main"
                    and e.get("GITHUB_WORKFLOW_REF") == "alexoaraujo/sistema-agenciador/.github/workflows/peos-postmerge-probes.yml@refs/heads/main"
                    and re.fullmatch(r"[a-f0-9]{40}", e.get("APPROVED_SHA", ""))
                    and e.get("APPROVED_SHA") == e.get("GITHUB_SHA") == e.get("GITHUB_WORKFLOW_SHA")
                    and e.get("ENV_APPROVED_SHA") == e.get("APPROVED_SHA"), "POSTMERGE_PROBE_CONTEXT_REJECTED")

def metadata(e, now, readback):
    b, ep, h, x = (e.get(k, "") for k in ("AGENCY_P2_BRANCH_ID", "AGENCY_P2_ENDPOINT_ID", "AGENCY_P2_DB_HOST", "AGENCY_P2_LEASE_EXPIRES_AT"))
    runtime.binding(b, ep, h, x, now)
    runtime.require(ep != "ep-fragrant-poetry-b69sk7pk", "POSTMERGE_PRODUCTION_ENDPOINT_REJECTED")
    token = e.get("AGENCY_P2_NEON_METADATA_TOKEN", "")
    runtime.require(bool(token) and not any(c.isspace() for c in token), "POSTMERGE_METADATA_TOKEN_MISSING")
    readback(b, ep, h, x, token)
    return b, ep, h, x

def run():
    e = os.environ
    context(e)
    b, ep, h, x = metadata(e, dt.datetime.now(dt.timezone.utc), runtime.attest)
    # Change only the isolated in-process module's host, after successful Neon readback.
    # The original legacy script and its static host remain untouched.
    concurrency.HOST = h
    concurrency.config(e.get("AGENCY_NEON_CONCURRENCY_DATABASE_URL", ""))
    concurrency.run()
    runtime.require(metadata(e, dt.datetime.now(dt.timezone.utc), runtime.attest) == (b, ep, h, x), "POSTMERGE_PROBE_METADATA_CHANGED")
    print("POSTMERGE_BRANCH_ID: "+b)
    print("POSTMERGE_ENDPOINT_ID: "+ep)
    print("POSTMERGE_LEASE_EXPIRES_AT: "+x)
    print("PASS_POSTMERGE_ADVISORY_PROBE_ONLY_NOT_FINANCIAL_GATE")

def selftest():
    now = dt.datetime(2026, 12, 7, 12, tzinfo=dt.timezone.utc)
    h = "ep-synthetic-123.c-2.sa-east-1.aws.neon.tech"
    e = {"GITHUB_REPOSITORY":"alexoaraujo/sistema-agenciador","GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_REF":"refs/heads/main","GITHUB_WORKFLOW_REF":"alexoaraujo/sistema-agenciador/.github/workflows/peos-postmerge-probes.yml@refs/heads/main","APPROVED_SHA":"a"*40,"GITHUB_SHA":"a"*40,"GITHUB_WORKFLOW_SHA":"a"*40,"ENV_APPROVED_SHA":"a"*40,"AGENCY_P2_BRANCH_ID":"br-synthetic-123","AGENCY_P2_ENDPOINT_ID":"ep-synthetic-123","AGENCY_P2_DB_HOST":h,"AGENCY_P2_LEASE_EXPIRES_AT":"2026-12-07T13:00:00Z","AGENCY_P2_NEON_METADATA_TOKEN":"synthetic"}
    context(e)
    calls=[]
    def readback(*args): calls.append(args)
    assert metadata(e,now,readback)[2]==h and len(calls)==1
    rejected=0
    for change in [{"GITHUB_REF":"refs/heads/other"},{"GITHUB_WORKFLOW_SHA":"b"*40},{"ENV_APPROVED_SHA":"b"*40},{"GITHUB_WORKFLOW_REF":"other"},{"AGENCY_P2_BRANCH_ID":runtime.PRODUCTION},{"AGENCY_P2_ENDPOINT_ID":"ep-fragrant-poetry-b69sk7pk","AGENCY_P2_DB_HOST":"ep-fragrant-poetry-b69sk7pk.c-2.sa-east-1.aws.neon.tech"},{"AGENCY_P2_DB_HOST":"wrong"},{"AGENCY_P2_LEASE_EXPIRES_AT":"2026-12-07T12:00:00Z"},{"AGENCY_P2_NEON_METADATA_TOKEN":""}]:
        try:
            test={**e,**change}
            context(test)
            metadata(test,now,readback)
        except runtime.PreflightBlocked: rejected+=1
        else: raise AssertionError("invalid probe accepted")
    assert len(calls)==1
    def fail(*args): raise runtime.PreflightBlocked("SYNTHETIC_READBACK_FAILURE")
    try: metadata(e,now,fail)
    except runtime.PreflightBlocked: rejected+=1
    else: raise AssertionError("failed readback accepted")
    concurrency.HOST=h
    url=f"postgresql://agenciador_concurrency_login:synthetic@{h}/agenciador_db?sslmode=verify-full&channel_binding=require"
    assert concurrency.config(url)["PGHOST"]==h
    for bad in [url.replace(h,"ep-other-123.c-2.sa-east-1.aws.neon.tech"),url.replace("verify-full","require"),url.replace("channel_binding=require","channel_binding=prefer"),url.replace("agenciador_concurrency_login","agenciador_runtime_login")]:
        try: concurrency.config(bad)
        except concurrency.ProbeError: rejected+=1
        else: raise AssertionError("invalid URL accepted")
    print(f"PASS_POSTMERGE_PROBE_SYNTHETIC rejected={rejected}")

if __name__ == "__main__":
    try:
        runtime.require(len(sys.argv)==2 and sys.argv[1] in ("selftest","probe"),"POSTMERGE_MODE_REJECTED")
        (selftest if sys.argv[1]=="selftest" else run)()
    except Exception:
        print("HOLD POSTMERGE_PROBE_REJECTED",file=sys.stderr)
        sys.exit(1)
