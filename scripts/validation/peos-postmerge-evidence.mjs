// Read-only post-merge evidence verifier; no admission, status publication or mutation.
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {pathToFileURL} from "node:url";
const repo="alexoaraujo/sistema-agenciador",source="935418a955b480126b80fc4d0b66b684bb00dcc0",ttl=3600000;
const canonicalUtc=x=>typeof x==="string"&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(Date.parse(x)).toISOString()===x.replace("Z",".000Z");
const need=(ok,code)=>{if(!ok)throw Error(code)},sha=x=>typeof x==="string"&&/^[a-f0-9]{40}$/.test(x),id=x=>Number.isSafeInteger(x)&&x>0;
const spec={e2e:{path:".github/workflows/peos-postmerge-e2e.yml",jobs:["contract","admission","live-e2e"]},custody:{path:".github/workflows/agency-p2-custody.yml",jobs:["dispatch-authorization","preflight","backup","readback","restore"]},probe:{path:".github/workflows/peos-postmerge-probes.yml",jobs:["contract","admission","preflight","protected-probe"]},financial:{path:".github/workflows/p0-financial-concurrency.yml",jobs:["financial-concurrency-recovery"],event:"push"}};
const kinds=Object.keys(spec),logJobs={"admission":["e2e","admission"],"live-e2e":["e2e","live-e2e"],"dispatch-authorization":["custody","dispatch-authorization"],backup:["custody","backup"],readback:["custody","readback"],restore:["custody","restore"],"probe-admission":["probe","admission"],"protected-probe":["probe","protected-probe"],financial:["financial","financial-concurrency-recovery"]};
function verify(d,e,now=Date.now()){
  need(sha(e.main)&&/^dpl_[A-Za-z0-9]+$/.test(e.deployment||"")&&kinds.every(k=>id(e[k]))&&new Set(kinds.map(k=>e[k])).size===kinds.length&&Number.isFinite(now),"POSTMERGE_PROFILE_REJECTED");
  need(d.main?.sha===e.main,"POSTMERGE_MAIN_CHANGED");
  const expiry=[];
  for(const kind of kinds){
    const r=d[kind],page=d[kind+"Jobs"],expected=spec[kind];
    need(r?.id===e[kind]&&r.repository?.full_name===repo&&r.head_repository?.full_name===repo&&r.head_branch==="main"&&r.head_sha===e.main&&r.path===expected.path&&r.event===(expected.event||"workflow_dispatch")&&r.status==="completed"&&r.conclusion==="success"&&id(r.run_attempt),"POSTMERGE_RUN_REJECTED");
    need(Array.isArray(page?.jobs)&&page.total_count===expected.jobs.length&&page.jobs.length===expected.jobs.length&&new Set(page.jobs.map(j=>j.id)).size===expected.jobs.length,"POSTMERGE_JOBS_INCOMPLETE");
    for(const name of expected.jobs){
      const matches=page.jobs.filter(j=>j.name===name),j=matches[0];
      need(matches.length===1&&id(j.id)&&j.run_id===r.id&&j.run_attempt===r.run_attempt&&j.head_sha===e.main&&j.status==="completed"&&j.conclusion==="success","POSTMERGE_JOB_NOT_EXACT_SUCCESS");
      const t=typeof j.completed_at==="string"&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(j.completed_at)?Date.parse(j.completed_at):NaN;
      need(Number.isFinite(t)&&t<=now&&now-t<ttl,"POSTMERGE_EVIDENCE_EXPIRED");expiry.push(t+ttl);
    }
  }
  const keys=Object.keys(logJobs),logs={};
  for(const k of keys){const raw=d.logs?.[k];need(typeof raw==="string"&&raw.length>0,"POSTMERGE_LOG_MISSING");logs[k]=raw.split(/\r?\n/).flatMap(s=>{const m=s.match(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z\s+(.*)$/);return m?[m[1].trim()]:[]})}
  const mark=(k,m)=>need(logs[k].includes(m),"POSTMERGE_MARKER_MISSING");
  function bind(k,key,val){const xs=logs[k].filter(s=>s.startsWith(key+":")).map(s=>s.slice(key.length+1).trim());need(xs.length>0&&xs.every(x=>x===val),"POSTMERGE_LOG_BINDING_MISMATCH")}
  for(const k of ["admission","live-e2e"]){bind(k,"POSTMERGE_EXECUTOR_SHA",e.main);bind(k,"POSTMERGE_DEPLOYMENT_ID",e.deployment);mark(k,"PASS_POSTMERGE_EXACT_MAIN_PREVIEW_AND_PROTECTED_ENVIRONMENT")}
  for(const m of ["PASS_POSTMERGE_NEON_LEASE_METADATA","PASS_POSTMERGE_READY_PREVIEW_CONFIG_ONLY","PASS_POSTMERGE_IMMUTABLE_ORIGIN_READBACK","PASS_POSTMERGE_AUTHENTICATED_RUNTIME_BINDING","PASS_P2_SCHEMA_0008_AUTH0_HTTP_CRUD_COMPANIES_DRIVERS_VEHICLES_LOADS_FREIGHTS","PASS_PREVIEW_P2_SCHEMA_0008_AND_NATURAL_SESSION_EXPIRATION","PASS_AUTH0_NEON_E2E_401_403_200_AND_LOGOUT","PASS_AUTH0_TEMP_USER_DELETED_AND_VERIFIED_ABSENT","PASS_POSTMERGE_NEON_POSTCHECK","PASS_POSTMERGE_PREVIEW_E2E_ONLY_NOT_ADMISSION"])mark("live-e2e",m);
  for(const k of ["probe-admission","protected-probe"]){bind(k,"POSTMERGE_EXECUTOR_SHA",e.main);mark(k,"PASS_POSTMERGE_EXACT_MAIN_AND_PROBE_ENVIRONMENT")}
  for(const m of ["PASS_P2_METADATA_AND_URL_CONTRACT","PASS_P2_DIRECT_TLS_PG19_RUNTIME_RLS_MANIFEST_READ_ONLY","PASS_POSTMERGE_ADVISORY_PROBE_ONLY_NOT_FINANCIAL_GATE"])mark("protected-probe",m);
  need(logs["protected-probe"].some(x=>/^PASS_NEON_PG19_DISTINCT_PIDS_TLS_LOCK_HANDOFF_NO_RESIDUE [1-9][0-9]* [1-9][0-9]*$/.test(x)&&x.split(" ")[1]!==x.split(" ")[2]),"POSTMERGE_ADVISORY_MARKER_MISSING");
  function value(k,key){const xs=logs[k].filter(s=>s.startsWith(key+":")).map(s=>s.slice(key.length+1).trim());need(xs.length>0&&xs.every(x=>x===xs[0]),"POSTMERGE_RESOURCE_BINDING_MISSING");return xs[0]}
  const branch=value("live-e2e","POSTMERGE_BRANCH_ID"),endpoint=value("live-e2e","POSTMERGE_ENDPOINT_ID"),lease=value("live-e2e","POSTMERGE_LEASE_EXPIRES_AT");
  need(/^br-[a-z0-9-]{8,60}$/.test(branch)&&branch!=="br-muddy-sound-b6kuslay"&&/^ep-[a-z0-9-]{8,60}$/.test(endpoint)&&endpoint!=="ep-fragrant-poetry-b69sk7pk"&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(lease)&&Number.isFinite(Date.parse(lease))&&new Date(Date.parse(lease)).toISOString()===lease.replace("Z",".000Z"),"POSTMERGE_RESOURCE_BINDING_REJECTED");
  for(const [k,v] of Object.entries({POSTMERGE_BRANCH_ID:branch,POSTMERGE_ENDPOINT_ID:endpoint,POSTMERGE_LEASE_EXPIRES_AT:lease}))bind("protected-probe",k,v);
  for(const m of ["PASS_HASHED_ATOMIC_PG19_BOOTSTRAP","PASS_OPERATIONAL_CRUD_AUTH_RLS_AUDIT_ROLLBACK","PASS_HTTP_FIXTURE_DATABASE_REMOVED","PASS_INDEPENDENT_SESSIONS_LOCK_AND_OVERPAYMENT","PASS_APPEND_ONLY_MUTATION_GUARDS","PASS_INDEPENDENT_CLUSTER_LOGICAL_RESTORE_BALANCE_RLS_AND_RUNTIME_DENIAL","PASS_FINANCIAL_SYNTHETIC_CLEANUP"])mark("financial",m);
  bind("dispatch-authorization","APPROVED_SHA",e.main);bind("dispatch-authorization","MIGRATION_SOURCE_SHA",source);
  const custodyBindings={};
  for(const role of ["SOURCE","RESTORE","RUNTIME"]){
    const bkey="PEOS_CUSTODY_"+role+"_BRANCH_ID",ekey="PEOS_CUSTODY_"+role+"_ENDPOINT_ID";
    const b=value("backup",bkey),ep=value("backup",ekey);
    need(/^br-[a-z0-9-]{8,60}$/.test(b)&&b!=="br-muddy-sound-b6kuslay"&&/^ep-[a-z0-9-]{8,60}$/.test(ep)&&ep!=="ep-fragrant-poetry-b69sk7pk","POSTMERGE_CUSTODY_RESOURCE_REJECTED");
    bind("restore",bkey,b);bind("restore",ekey,ep);
    custodyBindings[role.toLowerCase()]={branch:b,endpoint:ep};
    if(role!=="RUNTIME"){const lkey="PEOS_CUSTODY_"+role+"_LEASE_EXPIRES_AT",l=value("backup",lkey);need(canonicalUtc(l),"POSTMERGE_CUSTODY_LEASE_REJECTED");bind("restore",lkey,l);custodyBindings[role.toLowerCase()].lease=l;}
  }
  need(custodyBindings.runtime.branch===branch&&custodyBindings.runtime.endpoint===endpoint&&new Set(Object.values(custodyBindings).map(x=>x.branch)).size===3&&new Set(Object.values(custodyBindings).map(x=>x.endpoint)).size===3,"POSTMERGE_CUSTODY_ISOLATION_REJECTED");
  function fingerprint(k,m){const p=m+" ",v=logs[k].filter(x=>x.startsWith(p)).map(x=>x.slice(p.length));need(v.length>0&&v.every(x=>/^[a-f0-9]{64}$/.test(x)&&x===v[0]),"POSTMERGE_FINGERPRINT_REJECTED");return v[0]}
  const fp=fingerprint("backup","PASS_P2_ENCRYPTED_B2_UPLOAD_VERSIONED");
  need(fingerprint("readback","PASS_P2_INDEPENDENT_B2_READBACK_SHA256_COMPLIANCE")===fp&&fingerprint("restore","PASS_P2_REMOTE_RESTORE_FINGERPRINT")===fp,"POSTMERGE_FINGERPRINT_MISMATCH");
  mark("restore","PASS_P2_REMOTE_POSTGRES19_RESTORE_DATA_RLS_ACL_LEDGER_DELIVERY");for(const k of ["backup","readback","restore"])mark(k,"PASS_P2_LOCAL_TEMPORARY_CLEANUP");
  function migrationMap(t){
    need(t?.truncated===false&&Array.isArray(t.tree),"POSTMERGE_TREE_INCOMPLETE");
    const xs=t.tree.filter(x=>x.path==="db/migrations.sha256.json"||x.path.startsWith("db/migrations/")&&x.type!=="tree");
    need(xs.length===9&&new Set(xs.map(x=>x.path)).size===9&&xs.every(x=>x.mode==="100644"&&x.type==="blob"&&sha(x.sha))&&xs.some(x=>x.path==="db/migrations.sha256.json"),"POSTMERGE_MIGRATION_TREE_REJECTED");
    for(let i=1;i<=8;i++)need(xs.filter(x=>new RegExp("^db/migrations/"+String(i).padStart(4,"0")+"_[a-z0-9_]+[.]sql$").test(x.path)).length===1,"POSTMERGE_MIGRATION_SEQUENCE_REJECTED");
    return JSON.stringify(xs.map(x=>[x.path,x.mode,x.sha]).sort((a,b)=>a[0].localeCompare(b[0])));
  }
  need(migrationMap(d.mainTree)===migrationMap(d.sourceTree),"POSTMERGE_MIGRATION_MISMATCH");
  return {result:"PASS_POSTMERGE_FOUR_RUN_EVIDENCE_ONLY",main:e.main,deployment:e.deployment,e2e:e.e2e,custody:e.custody,probe:e.probe,financial:e.financial,branch,endpoint,lease,custody_resources:custodyBindings,remote_cleanup:"NOT_ATTESTED",financial_scope:"ISOLATED_CI_ONLY",source,identical_migration_files:9,ciphertext_sha256:fp,expires_at:new Date(Math.min(...expiry)).toISOString(),release:"HOLD_NOT_ATTESTED"};
}
function selftest(){
 const now=Date.parse("2026-12-07T11:30:00Z"),e={main:"a".repeat(40),deployment:"dpl_Test",e2e:1,custody:2,probe:3,financial:4},raw=ls=>ls.map(x=>"2026-12-07T11:00:00Z "+x).join("\n"),fp="b".repeat(64);
 const r=k=>({id:e[k],repository:{full_name:repo},head_repository:{full_name:repo},head_branch:"main",head_sha:e.main,path:spec[k].path,event:spec[k].event||"workflow_dispatch",status:"completed",conclusion:"success",run_attempt:1});
 const j=k=>({total_count:spec[k].jobs.length,jobs:spec[k].jobs.map((name,i)=>({name,id:e[k]*100+i,run_id:e[k],run_attempt:1,head_sha:e.main,status:"completed",conclusion:"success",completed_at:"2026-12-07T11:00:00Z"}))});
 const bind=["POSTMERGE_EXECUTOR_SHA: "+e.main,"POSTMERGE_DEPLOYMENT_ID: "+e.deployment,"PASS_POSTMERGE_EXACT_MAIN_PREVIEW_AND_PROTECTED_ENVIRONMENT"],clean="PASS_P2_LOCAL_TEMPORARY_CLEANUP";
 const probeBind=["POSTMERGE_EXECUTOR_SHA: "+e.main,"PASS_POSTMERGE_EXACT_MAIN_AND_PROBE_ENVIRONMENT"],resource=["POSTMERGE_BRANCH_ID: br-synthetic-123","POSTMERGE_ENDPOINT_ID: ep-synthetic-123","POSTMERGE_LEASE_EXPIRES_AT: 2026-12-07T12:00:00Z"];
 const custodyResource=["PEOS_CUSTODY_SOURCE_BRANCH_ID: br-source-123","PEOS_CUSTODY_SOURCE_ENDPOINT_ID: ep-source-123","PEOS_CUSTODY_SOURCE_LEASE_EXPIRES_AT: 2026-12-07T13:00:00Z","PEOS_CUSTODY_RESTORE_BRANCH_ID: br-restore-123","PEOS_CUSTODY_RESTORE_ENDPOINT_ID: ep-restore-123","PEOS_CUSTODY_RESTORE_LEASE_EXPIRES_AT: 2026-12-07T13:00:00Z","PEOS_CUSTODY_RUNTIME_BRANCH_ID: br-synthetic-123","PEOS_CUSTODY_RUNTIME_ENDPOINT_ID: ep-synthetic-123"];
 const tree={truncated:false,tree:[{path:"db/migrations.sha256.json",mode:"100644",type:"blob",sha:"c".repeat(40)},...Array.from({length:8},(_,i)=>({path:"db/migrations/"+String(i+1).padStart(4,"0")+"_x.sql",mode:"100644",type:"blob",sha:"d".repeat(40)}))]};
 const d={main:{sha:e.main},e2e:r("e2e"),custody:r("custody"),e2eJobs:j("e2e"),custodyJobs:j("custody"),probe:r("probe"),probeJobs:j("probe"),financial:r("financial"),financialJobs:j("financial"),mainTree:tree,sourceTree:tree,logs:{admission:raw(bind),"live-e2e":raw([...bind,...resource,"PASS_POSTMERGE_NEON_LEASE_METADATA","PASS_POSTMERGE_READY_PREVIEW_CONFIG_ONLY","PASS_POSTMERGE_IMMUTABLE_ORIGIN_READBACK","PASS_POSTMERGE_AUTHENTICATED_RUNTIME_BINDING","PASS_P2_SCHEMA_0008_AUTH0_HTTP_CRUD_COMPANIES_DRIVERS_VEHICLES_LOADS_FREIGHTS","PASS_PREVIEW_P2_SCHEMA_0008_AND_NATURAL_SESSION_EXPIRATION","PASS_AUTH0_NEON_E2E_401_403_200_AND_LOGOUT","PASS_AUTH0_TEMP_USER_DELETED_AND_VERIFIED_ABSENT","PASS_POSTMERGE_NEON_POSTCHECK","PASS_POSTMERGE_PREVIEW_E2E_ONLY_NOT_ADMISSION"]),"dispatch-authorization":raw(["APPROVED_SHA: "+e.main,"MIGRATION_SOURCE_SHA: "+source]),backup:raw([...custodyResource,"PASS_P2_ENCRYPTED_B2_UPLOAD_VERSIONED "+fp,clean]),readback:raw(["PASS_P2_INDEPENDENT_B2_READBACK_SHA256_COMPLIANCE "+fp,clean]),restore:raw([...custodyResource,"PASS_P2_REMOTE_RESTORE_FINGERPRINT "+fp,"PASS_P2_REMOTE_POSTGRES19_RESTORE_DATA_RLS_ACL_LEDGER_DELIVERY",clean]),"probe-admission":raw(probeBind),"protected-probe":raw([...probeBind,...resource,"PASS_P2_METADATA_AND_URL_CONTRACT","PASS_P2_DIRECT_TLS_PG19_RUNTIME_RLS_MANIFEST_READ_ONLY","PASS_POSTMERGE_ADVISORY_PROBE_ONLY_NOT_FINANCIAL_GATE","PASS_NEON_PG19_DISTINCT_PIDS_TLS_LOCK_HANDOFF_NO_RESIDUE 123 456"]),financial:raw(["PASS_HASHED_ATOMIC_PG19_BOOTSTRAP","PASS_OPERATIONAL_CRUD_AUTH_RLS_AUDIT_ROLLBACK","PASS_HTTP_FIXTURE_DATABASE_REMOVED","PASS_INDEPENDENT_SESSIONS_LOCK_AND_OVERPAYMENT","PASS_APPEND_ONLY_MUTATION_GUARDS","PASS_INDEPENDENT_CLUSTER_LOGICAL_RESTORE_BALANCE_RLS_AND_RUNTIME_DENIAL","PASS_FINANCIAL_SYNTHETIC_CLEANUP"])}};
 assert.equal(verify(d,e,now).release,"HOLD_NOT_ATTESTED");
 const cases=[x=>delete x.e2e,x=>x.main.sha="f".repeat(40),x=>x.e2e.path=".github/workflows/agency-p2-combined-e2e.yml",x=>x.e2e.event="push",x=>x.e2e.head_sha="f".repeat(40),x=>x.custody.conclusion="failure",x=>x.e2eJobs.jobs[2].conclusion="skipped",x=>x.custodyJobs.jobs[0].run_attempt=2,x=>x.custodyJobs.jobs.pop(),x=>x.e2eJobs.jobs[0].completed_at="2026-12-07T10:30:00Z",x=>x.e2eJobs.jobs[0].completed_at="2026-12-07T11:31:00Z",x=>delete x.e2eJobs.jobs[0].completed_at,x=>x.logs.admission=x.logs.admission.replace(e.deployment,"dpl_Wrong"),x=>x.logs["live-e2e"]=x.logs["live-e2e"].replace("PASS_POSTMERGE_NEON_POSTCHECK","SKIPPED"),x=>delete x.logs.restore,x=>x.logs.restore=x.logs.restore.replace(fp,"e".repeat(64)),x=>x.logs.restore=x.logs.restore.replace(clean,"SKIPPED"),x=>x.sourceTree.truncated=true,x=>x.sourceTree.tree[1].mode="120000",x=>x.sourceTree.tree[1].sha="f".repeat(40),x=>x.mainTree.tree.pop(),x=>x.logs["dispatch-authorization"]=x.logs["dispatch-authorization"].replace(source,"f".repeat(40))];
 cases.push(x=>x.logs["live-e2e"]=x.logs["live-e2e"].replace("PASS_POSTMERGE_IMMUTABLE_ORIGIN_READBACK","SKIPPED"),x=>x.logs["live-e2e"]=x.logs["live-e2e"].replace("PASS_POSTMERGE_AUTHENTICATED_RUNTIME_BINDING","SKIPPED"),x=>delete x.probe,x=>delete x.financial,x=>x.probeJobs.jobs[3].conclusion="skipped",x=>x.financial.event="pull_request",x=>x.financial.head_sha="f".repeat(40),x=>x.logs["protected-probe"]=x.logs["protected-probe"].replace("br-synthetic-123","br-other-123"),x=>x.logs["protected-probe"]=x.logs["protected-probe"].replace("ep-synthetic-123","ep-other-123"),x=>x.logs["protected-probe"]=x.logs["protected-probe"].replace("12:00:00Z","13:00:00Z"),x=>x.logs["protected-probe"]=x.logs["protected-probe"].replace("123 456","123 123"),x=>x.logs.financial=x.logs.financial.replace("PASS_FINANCIAL_SYNTHETIC_CLEANUP","SKIPPED"),x=>x.logs["live-e2e"]=x.logs["live-e2e"].replace("br-synthetic-123","br-muddy-sound-b6kuslay"),x=>x.logs["probe-admission"]=x.logs["probe-admission"].replace(e.main,"f".repeat(40)));
 cases.push(x=>x.logs.backup=x.logs.backup.replace("br-source-123","br-other-123"),x=>x.logs.restore=x.logs.restore.replace("ep-restore-123","ep-other-123"),x=>{for(const k of ["backup","restore"])x.logs[k]=x.logs[k].replace("br-source-123","br-synthetic-123")},x=>{for(const k of ["backup","restore"])x.logs[k]=x.logs[k].replace("PEOS_CUSTODY_RUNTIME_BRANCH_ID: br-synthetic-123","PEOS_CUSTODY_RUNTIME_BRANCH_ID: br-other-123")},x=>x.logs.restore=x.logs.restore.replace("PEOS_CUSTODY_SOURCE_LEASE_EXPIRES_AT: 2026-12-07T13:00:00Z","PEOS_CUSTODY_SOURCE_LEASE_EXPIRES_AT: invalid"));
 assert.throws(()=>verify(d,{...e,probe:e.e2e},now));
 for(const mutate of cases){const x=JSON.parse(JSON.stringify(d));mutate(x);assert.throws(()=>verify(x,e,now))}
 console.log(JSON.stringify({result:"PASS_POSTMERGE_EVIDENCE_SYNTHETIC",rejected:cases.length}));
}
function gh(path,json=true){try{const out=execFileSync("gh",["api","--hostname","github.com","repos/"+repo+path],{encoding:"utf8",stdio:["ignore","pipe","pipe"],timeout:90000,maxBuffer:64*1024*1024});return json?JSON.parse(out):out}catch{throw Error("POSTMERGE_READBACK_FAILED")}}
export function read(e){
 need(execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8",stdio:["ignore","pipe","pipe"]}).trim()===e.main,"POSTMERGE_CHECKOUT_MISMATCH");
 const d={main:gh("/commits/main"),logs:{},mainTree:gh("/git/trees/"+e.main+"?recursive=1"),sourceTree:gh("/git/trees/"+source+"?recursive=1")};
 for(const k of kinds){
    d[k]=gh("/actions/runs/"+e[k]);
    need(d[k]?.id===e[k]&&id(d[k].run_attempt)&&d[k].head_sha===e.main&&d[k].status==="completed"&&d[k].conclusion==="success","POSTMERGE_ATTEMPT_LOOKUP_REJECTED");
    d[k+"Jobs"]=gh("/actions/runs/"+e[k]+"/attempts/"+d[k].run_attempt+"/jobs?per_page=100");
  }
 for(const [key,[kind,name]] of Object.entries(logJobs)){const j=d[kind+"Jobs"].jobs.filter(x=>x.name===name);need(j.length===1&&id(j[0].id),"POSTMERGE_JOB_LOOKUP_REJECTED");d.logs[key]=gh("/actions/jobs/"+j[0].id+"/logs",false)}
 verify(d,e);
 need(gh("/commits/main").sha===e.main&&kinds.every(k=>{const r=gh("/actions/runs/"+e[k]);return r.id===d[k].id&&r.run_attempt===d[k].run_attempt&&r.head_sha===d[k].head_sha&&r.path===d[k].path&&r.event===d[k].event&&r.repository?.full_name===repo&&r.head_repository?.full_name===repo&&r.head_branch==="main"&&r.status==="completed"&&r.conclusion==="success"}),"POSTMERGE_EVIDENCE_CHANGED");
 return verify(d,e);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)try{const [mode,main,deployment,e2e,custody,probe,financial]=process.argv.slice(2);if(mode==="selftest"&&process.argv.length===3)selftest();else{need(mode==="verify"&&process.argv.length===9&&sha(main)&&/^dpl_[A-Za-z0-9]+$/.test(deployment||"")&&[e2e,custody,probe,financial].every(x=>/^[1-9][0-9]*$/.test(x||"")&&id(Number(x)))&&new Set([e2e,custody,probe,financial]).size===4,"POSTMERGE_USAGE_REJECTED");console.log(JSON.stringify(read({main,deployment,e2e:Number(e2e),custody:Number(custody),probe:Number(probe),financial:Number(financial)}),null,2))}}catch(e){console.error("HOLD "+(/^[A-Z0-9_]{1,100}$/.test(e?.message||"")?e.message:"POSTMERGE_EVIDENCE_FAILED"));process.exitCode=1;}
