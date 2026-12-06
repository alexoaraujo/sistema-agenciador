#!/usr/bin/env node
// Read-only operator evidence verifier; not a required check or release authorization.
// Node 26 + authenticated GitHub CLI. Never prints raw logs or credentials.
import { execFileSync } from "node:child_process";
// Freshness is checked against each required job's completion, not run.updated_at.
const MAX_EVIDENCE_AGE_MS = 60 * 60 * 1000;
function verifyEvidence(d,e,now=Date.now()){
  const repo="alexoaraujo/sistema-agenciador";
  const require=(ok,code)=>{if(!ok)throw new Error(code)};
  for(const k of ["main","head","merge","source"])require(/^[a-f0-9]{40}$/.test(e[k]??""),"INVALID_EXPECTED_SHA");
  for(const k of ["pr","e2e","custody"])require(Number.isSafeInteger(e[k])&&e[k]>0,"INVALID_EXPECTED_ID");
  require(e.pr===38&&e.e2e!==e.custody,"PROFILE_REJECTED");
  require(d.main?.sha===e.main,"MAIN_CHANGED");
  const p=d.pr;
  require(p?.number===e.pr&&p.state==="open"&&p.head?.sha===e.head&&p.base?.sha===e.main&&p.base?.ref==="main"&&p.merge_commit_sha===e.merge&&p.head?.repo?.full_name===repo&&p.base?.repo?.full_name===repo,"PR_BINDING_MISMATCH");
  require(d.merge?.sha===e.merge&&JSON.stringify(d.merge.parents?.map(x=>x.sha))===JSON.stringify([e.main,e.head]),"MERGE_PARENT_MISMATCH");
  function run(r,jobPage,id,path,names){
    require(r?.id===id&&r.repository?.full_name===repo&&r.head_repository?.full_name===repo&&r.head_branch==="main"&&r.head_sha===e.main&&r.event==="workflow_dispatch"&&r.path===path&&r.status==="completed"&&r.conclusion==="success"&&Number.isSafeInteger(r.run_attempt)&&r.run_attempt>0,"RUN_BINDING_OR_RESULT_REJECTED");
    const js=jobPage?.jobs;
    require(Array.isArray(js)&&jobPage.total_count===names.length&&js.length===names.length,"JOB_SET_INCOMPLETE");
    require(new Set(js.map(j=>j.id)).size===names.length,"DUPLICATE_JOB_ID");
    for(const n of names){const j=js.filter(j=>j.name===n);require(j.length===1&&Number.isSafeInteger(j[0].id)&&j[0].run_id===id&&j[0].run_attempt===r.run_attempt&&j[0].head_sha===e.main&&j[0].status==="completed"&&j[0].conclusion==="success","JOB_NOT_EXACT_SUCCESS")}
  }
  function checkFreshness(page){
    require(Number.isFinite(now),"INVALID_CLOCK");
    for(const j of page.jobs){
      const t=typeof j.completed_at==="string"&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(j.completed_at)?Date.parse(j.completed_at):NaN;
      require(Number.isFinite(t)&&t<=now&&now-t<MAX_EVIDENCE_AGE_MS,"EVIDENCE_EXPIRED_OR_INVALID_TIME");
    }
  }
  run(d.e2e,d.e2eJobs,e.e2e,".github/workflows/agency-p2-combined-e2e.yml",["contract","admission","live-e2e"]);
  run(d.custody,d.custodyJobs,e.custody,".github/workflows/agency-p2-custody.yml",["dispatch-authorization","preflight","backup","readback","restore"]);
  checkFreshness(d.e2eJobs);checkFreshness(d.custodyJobs);
  function lines(raw){require(typeof raw==="string"&&raw.length>0,"LOG_MISSING");return raw.split(/\r?\n/).flatMap(s=>{const m=s.match(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z\s+(.*)$/);return m?[m[1].trim()]:[]})}
  const logs=Object.fromEntries(["admission","live-e2e","dispatch-authorization","backup","readback","restore"].map(k=>[k,lines(d.logs?.[k])]));
  function bind(ls,key,val){const xs=ls.filter(s=>s.startsWith(key+":")).map(s=>s.slice(key.length+1).trim());require(xs.length>0&&xs.every(x=>x===String(val)),"LOG_BINDING_MISMATCH")}
  function mark(ls,m){require(ls.includes(m),"PASS_MARKER_MISSING")}
  for(const k of ["admission","live-e2e"]){const l=logs[k];for(const [name,value] of Object.entries({APPROVED_SHA:e.main,CANDIDATE_PR:e.pr,CANDIDATE_HEAD_SHA:e.head,CANDIDATE_MERGE_SHA:e.merge}))bind(l,name,value);mark(l,"PASS_COMBINED_EXACT_PR_MAIN_AND_PROTECTED_ENVIRONMENT")}
  for(const m of ["PASS_COMBINED_NEON_LEASE_METADATA","PASS_COMBINED_EXACT_READY_DEPLOYMENT_ALIAS_AND_PREVIEW_BINDING","PASS_P2_SCHEMA_0008_AUTH0_HTTP_CRUD_COMPANIES_DRIVERS_VEHICLES_LOADS_FREIGHTS","PASS_PREVIEW_P2_SCHEMA_0008_AND_NATURAL_SESSION_EXPIRATION","PASS_AUTH0_NEON_E2E_401_403_200_AND_LOGOUT","PASS_AUTH0_TEMP_USER_DELETED_AND_VERIFIED_ABSENT"])mark(logs["live-e2e"],m);
  bind(logs["dispatch-authorization"],"APPROVED_SHA",e.main);bind(logs["dispatch-authorization"],"MIGRATION_SOURCE_SHA",e.source);
  function fingerprint(ls,marker){const prefix=marker+" ";const v=ls.filter(s=>s.startsWith(prefix)).map(s=>s.slice(prefix.length));require(v.length>0&&v.every(x=>/^[a-f0-9]{64}$/.test(x)&&x===v[0]),"FINGERPRINT_MISSING_OR_INVALID");return v[0]}
  const fp=fingerprint(logs.backup,"PASS_P2_ENCRYPTED_B2_UPLOAD_VERSIONED");
  require(fingerprint(logs.readback,"PASS_P2_INDEPENDENT_B2_READBACK_SHA256_COMPLIANCE")===fp&&fingerprint(logs.restore,"PASS_P2_REMOTE_RESTORE_FINGERPRINT")===fp,"FINGERPRINT_MISMATCH");
  mark(logs.restore,"PASS_P2_REMOTE_POSTGRES19_RESTORE_DATA_RLS_ACL_LEDGER_DELIVERY");
  for(const k of ["backup","readback","restore"])mark(logs[k],"PASS_P2_LOCAL_TEMPORARY_CLEANUP");
  function migrationMap(t){require(t?.truncated===false&&Array.isArray(t.tree),"TREE_INCOMPLETE");const entries=t.tree.filter(x=>x.path==="db/migrations.sha256.json"||(/^db\/migrations\/\d{4}_.+\.sql$/.test(x.path)));require(entries.length===9&&entries.every(x=>x.type==="blob"&&/^[a-f0-9]{40}$/.test(x.sha)),"MIGRATION_PROFILE_MISMATCH");require(new Set(entries.map(x=>x.path)).size===9&&entries.some(x=>x.path==="db/migrations.sha256.json"),"MIGRATION_PATH_MISMATCH");for(let i=1;i<=8;i++)require(entries.filter(x=>x.path.startsWith("db/migrations/"+String(i).padStart(4,"0")+"_")).length===1,"MIGRATION_SEQUENCE_MISMATCH");return JSON.stringify(entries.map(x=>[x.path,x.sha]).sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0))}
  const m=migrationMap(d.sourceTree);require(migrationMap(d.headTree)===m&&migrationMap(d.mergeTree)===m,"MIGRATION_BLOBS_DIFFER");
  return {result:"PASS_PROTECTED_EVIDENCE_ONLY",pr:e.pr,main:e.main,head:e.head,merge:e.merge,migration_source:e.source,e2e_run:e.e2e,custody_run:e.custody,ciphertext_sha256:fp,identical_migration_files:9,expires_at:new Date(Math.min(...[...d.e2eJobs.jobs,...d.custodyJobs.jobs].map(j=>Date.parse(j.completed_at)))+MAX_EVIDENCE_AGE_MS).toISOString(),admission:"NOT_ATTESTED"};
}
function selftest(){
 const now=Date.parse("2026-12-06T00:30:00Z");
 const repo="alexoaraujo/sistema-agenciador",e={pr:38,main:"a".repeat(40),head:"b".repeat(40),merge:"c".repeat(40),source:"d".repeat(40),e2e:1,custody:2};
 const run=(id,path)=>({id,repository:{full_name:repo},head_repository:{full_name:repo},head_branch:"main",head_sha:e.main,event:"workflow_dispatch",path,status:"completed",conclusion:"success",run_attempt:1});
 const jobs=(id,names)=>({total_count:names.length,jobs:names.map((name,i)=>({id:id*100+i+1,name,run_id:id,run_attempt:1,head_sha:e.main,status:"completed",conclusion:"success",completed_at:"2026-12-06T00:00:00Z"}))});
 const raw=ls=>ls.map(x=>"2026-12-06T00:00:00.123Z "+x).join("\n"),fp="e".repeat(64),bind=["APPROVED_SHA: "+e.main,"CANDIDATE_PR: 38","CANDIDATE_HEAD_SHA: "+e.head,"CANDIDATE_MERGE_SHA: "+e.merge,"PASS_COMBINED_EXACT_PR_MAIN_AND_PROTECTED_ENVIRONMENT"],clean="PASS_P2_LOCAL_TEMPORARY_CLEANUP";
 const tree={truncated:false,tree:[{path:"db/migrations.sha256.json",type:"blob",sha:"1".repeat(40)},...Array.from({length:8},(_,i)=>({path:"db/migrations/"+String(i+1).padStart(4,"0")+"_x.sql",type:"blob",sha:"2".repeat(40)}))]};
 const d={main:{sha:e.main},pr:{number:38,state:"open",head:{sha:e.head,repo:{full_name:repo}},base:{sha:e.main,ref:"main",repo:{full_name:repo}},merge_commit_sha:e.merge},merge:{sha:e.merge,parents:[{sha:e.main},{sha:e.head}]},e2e:run(1,".github/workflows/agency-p2-combined-e2e.yml"),custody:run(2,".github/workflows/agency-p2-custody.yml"),e2eJobs:jobs(1,["contract","admission","live-e2e"]),custodyJobs:jobs(2,["dispatch-authorization","preflight","backup","readback","restore"]),logs:{admission:raw(bind),"live-e2e":raw([...bind,"PASS_COMBINED_NEON_LEASE_METADATA","PASS_COMBINED_EXACT_READY_DEPLOYMENT_ALIAS_AND_PREVIEW_BINDING","PASS_P2_SCHEMA_0008_AUTH0_HTTP_CRUD_COMPANIES_DRIVERS_VEHICLES_LOADS_FREIGHTS","PASS_PREVIEW_P2_SCHEMA_0008_AND_NATURAL_SESSION_EXPIRATION","PASS_AUTH0_NEON_E2E_401_403_200_AND_LOGOUT","PASS_AUTH0_TEMP_USER_DELETED_AND_VERIFIED_ABSENT"]),"dispatch-authorization":raw(["APPROVED_SHA: "+e.main,"MIGRATION_SOURCE_SHA: "+e.source]),backup:raw(["PASS_P2_ENCRYPTED_B2_UPLOAD_VERSIONED "+fp,clean]),readback:raw(["PASS_P2_INDEPENDENT_B2_READBACK_SHA256_COMPLIANCE "+fp,clean]),restore:raw(["PASS_P2_REMOTE_RESTORE_FINGERPRINT "+fp,"PASS_P2_REMOTE_POSTGRES19_RESTORE_DATA_RLS_ACL_LEDGER_DELIVERY",clean])},sourceTree:tree,headTree:tree,mergeTree:tree};
 if(verifyEvidence(d,e,now).result!=="PASS_PROTECTED_EVIDENCE_ONLY")throw Error("SELFTEST_VALID_FAILED");
 const cases=[
 ["expired",x=>x.e2eJobs.jobs[0].completed_at="2026-12-05T23:30:00Z"],
 ["missing-completion",x=>delete x.custodyJobs.jobs[0].completed_at],
 ["future-completion",x=>x.e2eJobs.jobs[0].completed_at="2026-12-06T00:31:00Z"],
 ["missing-evidence",x=>delete x.e2e],
 ["wrong-main",x=>x.main.sha="f".repeat(40)],
 ["wrong-head",x=>x.pr.head.sha="f".repeat(40)],
 ["wrong-merge-parent",x=>x.merge.parents.reverse()],
 ["wrong-workflow",x=>x.e2e.path=".github/workflows/other.yml"],
 ["wrong-run-head",x=>x.custody.head_sha="f".repeat(40)],
 ["fork",x=>x.e2e.head_repository.full_name="other/repo"],
 ["skipped-job",x=>x.e2eJobs.jobs[2].conclusion="skipped"],
 ["failed-job",x=>x.custodyJobs.jobs[4].conclusion="failure"],
 ["missing-job",x=>x.custodyJobs.jobs.pop()],
 ["wrong-attempt",x=>x.e2eJobs.jobs[0].run_attempt=2],
 ["wrong-log-sha",x=>x.logs.admission=x.logs.admission.replace(e.head,"f".repeat(40))],
 ["missing-real-marker",x=>x.logs["live-e2e"]=x.logs["live-e2e"].replace("PASS_AUTH0_NEON_E2E_401_403_200_AND_LOGOUT","SKIPPED")],
 ["fingerprint-mismatch",x=>x.logs.readback=x.logs.readback.replace(fp,"f".repeat(64))],
 ["missing-cleanup",x=>x.logs.restore=x.logs.restore.replace(clean,"SKIPPED")],
 ["truncated-tree",x=>x.sourceTree.truncated=true],
 ["changed-migration",x=>x.headTree.tree[1].sha="3".repeat(40)],
 ["missing-manifest",x=>x.mergeTree.tree.shift()]
 ];
 for(const [name,mutate] of cases){const x=JSON.parse(JSON.stringify(d));mutate(x);let rejected=false;try{verifyEvidence(x,e,now)}catch{rejected=true}if(!rejected)throw Error("SELFTEST_ACCEPTED_"+name)}
 return {valid:1,rejected:cases.length};
}
const repo="alexoaraujo/sistema-agenciador";
function gh(path,asJson=true){
  try {
    const out=execFileSync("gh",["api","--hostname","github.com","repos/"+repo+path],{encoding:"utf8",stdio:["ignore","pipe","pipe"],timeout:90000,maxBuffer:64*1024*1024});
    return asJson?JSON.parse(out):out;
  } catch {throw new Error("GITHUB_READBACK_FAILED")}
}
function readEvidence(e){
  const main=gh("/commits/main"),pr=gh("/pulls/"+e.pr),merge=gh("/git/commits/"+e.merge);
  const e2e=gh("/actions/runs/"+e.e2e),custody=gh("/actions/runs/"+e.custody);
  const e2eJobs=gh("/actions/runs/"+e.e2e+"/jobs?per_page=100"),custodyJobs=gh("/actions/runs/"+e.custody+"/jobs?per_page=100");
  const logs={};
  for(const name of ["admission","live-e2e","dispatch-authorization","backup","readback","restore"]){
    const j=[...e2eJobs.jobs,...custodyJobs.jobs].filter(j=>j.name===name);
    if(j.length!==1||!Number.isSafeInteger(j[0].id)||j[0].id<=0)throw new Error("JOB_LOOKUP_REJECTED");
    logs[name]=gh("/actions/jobs/"+j[0].id+"/logs",false);
  }
  const sourceTree=gh("/git/trees/"+e.source+"?recursive=1"),headTree=gh("/git/trees/"+e.head+"?recursive=1"),mergeTree=gh("/git/trees/"+e.merge+"?recursive=1");
  const output=verifyEvidence({main,pr,merge,e2e,custody,e2eJobs,custodyJobs,sourceTree,headTree,mergeTree,logs},e);
  const latest=gh("/pulls/"+e.pr);
  if(gh("/commits/main").sha!==e.main||latest.state!=="open"||latest.head?.sha!==e.head||latest.base?.sha!==e.main||latest.merge_commit_sha!==e.merge||gh("/actions/runs/"+e.e2e).run_attempt!==e2e.run_attempt||gh("/actions/runs/"+e.custody).run_attempt!==custody.run_attempt)throw new Error("EVIDENCE_CHANGED_DURING_READBACK");
  // Recheck time at the end of remote readback; a run may age out mid-verification.
  verifyEvidence({main,pr,merge,e2e,custody,e2eJobs,custodyJobs,sourceTree,headTree,mergeTree,logs},e);
  return output;
}
try{
 const args=process.argv.slice(2);
 if(args.length===1&&args[0]==="selftest"){console.log(JSON.stringify(selftest()));}
 else{
   if(args.length!==8||args[0]!=="verify")throw new Error("USAGE_VERIFY_PR_MAIN_HEAD_MERGE_SOURCE_E2E_RUN_CUSTODY_RUN");
   const [,pr,main,head,merge,source,e2e,custody]=args;
   if(![pr,e2e,custody].every(x=>/^[1-9][0-9]*$/.test(x)&&Number.isSafeInteger(Number(x)))||![main,head,merge,source].every(x=>/^[a-f0-9]{40}$/.test(x))||Number(pr)!==38)throw new Error("INVALID_ARGUMENTS");
   console.log(JSON.stringify(readEvidence({pr:Number(pr),main,head,merge,source,e2e:Number(e2e),custody:Number(custody)}),null,2));
 }
}catch(err){const msg=err?.message;console.error("HOLD "+(/^[A-Z0-9_]{1,100}$/.test(msg??"")?msg:"VERIFICATION_ERROR"));process.exitCode=1;}
