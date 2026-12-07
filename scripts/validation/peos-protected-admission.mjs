#!/usr/bin/env node
// Trusted staging publisher. No merge capability or final admission status in this revision.
import {execFileSync} from "node:child_process";
import {createSign} from "node:crypto";
const repo="alexoaraujo/sistema-agenciador",context="peos-protected-admission-staging";
const sha=x=>typeof x==="string"&&/^[0-9a-f]{40}$/.test(x);
const id=x=>Number.isSafeInteger(x)&&x>0;
const need=(ok,code)=>{if(!ok)throw Error(code)};
const childEnv={...process.env};
for(const k of ["PEOS_APP_PRIVATE_KEY","PEOS_APP_ID","PEOS_INSTALLATION_ID"])delete childEnv[k];
function gh(path){
  try{return JSON.parse(execFileSync("gh",["api","repos/"+repo+path],{encoding:"utf8",stdio:["ignore","pipe","pipe"],timeout:45000,maxBuffer:32*1024*1024,env:childEnv}))}
  catch{throw Error("GITHUB_READBACK_FAILED")}
}
async function api(path,token,body,method="POST"){
  const r=await fetch("https://api.github.com"+path,{method,headers:{Authorization:"Bearer "+token,Accept:"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28"},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(30000)});
  if(!r.ok)throw Error("APP_API_FAILED");
  return r.json();
}
async function appToken(){
  const app=process.env.PEOS_APP_ID,installation=process.env.PEOS_INSTALLATION_ID,key=process.env.PEOS_APP_PRIVATE_KEY;
  need(/^[1-9][0-9]*$/.test(app||"")&&/^[1-9][0-9]*$/.test(installation||"")&&key,"APP_NOT_CONFIGURED");
  const b=x=>Buffer.from(JSON.stringify(x)).toString("base64url");
  const now=Math.floor(Date.now()/1000),data=b({alg:"RS256",typ:"JWT"})+"."+b({iat:now-60,exp:now+480,iss:app});
  const jwt=data+"."+createSign("RSA-SHA256").update(data).sign(key,"base64url");
  const t=await api("/app/installations/"+installation+"/access_tokens",jwt,{repositories:["sistema-agenciador"],permissions:{statuses:"write"}});
  need(typeof t.token==="string"&&t.permissions?.statuses==="write"&&(!t.permissions.contents||t.permissions.contents==="read"),"APP_TOKEN_REJECTED");
  return t.token;
}
let token,head,merge;
async function publish(state,description){
  need(token&&sha(head),"STATUS_BINDING_MISSING");
  const target="https://github.com/"+repo+"/actions/runs/"+process.env.GITHUB_RUN_ID;
  const v=await api("/repos/"+repo+"/statuses/"+head,token,{state,context,description,target_url:target});
  // The creation response has a status id, not a top-level commit SHA.
  const combined=await api("/repos/"+repo+"/commits/"+head+"/status?per_page=100",token,undefined,"GET");
  verifyStatusReadback(v,combined,head,state,description,target);
}
function verifyStatusReadback(created,combined,expectedHead,state,description,target){
  need(id(created?.id)&&created.state===state&&created.context===context&&created.target_url===target&&created.description===description,"STATUS_CREATION_MISMATCH");
  need(combined?.sha===expectedHead&&combined.repository?.full_name===repo&&Array.isArray(combined.statuses)&&combined.total_count===combined.statuses.length,"STATUS_READBACK_MISMATCH");
  const matches=combined.statuses.filter(x=>x.context===context);
  need(matches.length===1&&matches[0].id===created.id&&matches[0].state===state&&matches[0].target_url===target&&matches[0].description===description,"STATUS_READBACK_MISMATCH");
}
function selectRequiredCheck(checks,name,head,branch){
  need(checks&&Array.isArray(checks.check_runs)&&checks.total_count===checks.check_runs.length,"CHECK_RUN_INVENTORY_INCOMPLETE");
  const matches=checks.check_runs.filter(c=>c.name===name&&c.app?.id===15368&&c.head_sha===head);
  need(matches.length>0,"REQUIRED_CHECK_MISSING");
  need(matches.every(c=>Number.isFinite(Date.parse(c.started_at))),"CHECK_RUN_TIMESTAMP_MISSING");
  matches.sort((a,b)=>Date.parse(b.started_at||b.completed_at||0)-Date.parse(a.started_at||a.completed_at||0));
  const c=matches[0];
  need(c.status==="completed"&&c.conclusion==="success"&&c.head_sha===head,"REQUIRED_CHECK_NOT_SUCCESS");
  const m=typeof c.details_url==="string"?c.details_url.match(/\/actions\/runs\/([0-9]+)\/job\/([0-9]+)$/):null;
  need(m&&Number(m[2])===c.id,"REQUIRED_CHECK_RUN_BINDING_MISSING");
  return {runId:Number(m[1]),jobId:Number(m[2])};
}
function verifyRequiredWorkflowRun(r,jobs,selected,name,head,branch){
  need(r?.id===selected.runId&&r.path===".github/workflows/domain-ci.yml"&&r.event==="pull_request"&&r.head_sha===head&&r.head_branch===branch&&r.repository?.full_name===repo&&r.head_repository?.full_name===repo&&r.status==="completed"&&r.conclusion==="success"&&Number.isSafeInteger(r.run_attempt)&&r.run_attempt>0,"REQUIRED_WORKFLOW_RUN_REJECTED");
  need(jobs&&Array.isArray(jobs.jobs)&&jobs.total_count===jobs.jobs.length,"REQUIRED_JOB_INVENTORY_INCOMPLETE");
  const j=jobs.jobs.filter(x=>x.id===selected.jobId&&x.name===name);
  need(j.length===1&&j[0].run_id===selected.runId&&j[0].run_attempt===r.run_attempt&&j[0].head_sha===head&&j[0].status==="completed"&&j[0].conclusion==="success","REQUIRED_JOB_ATTEMPT_REJECTED");
}
function selftest(){
  const head="a".repeat(40),branch="candidate/test",runId=123,jobId=456;
  const status={id:12,state:"success",context,description:"Staging evidence only",target_url:"https://github.com/"+repo+"/actions/runs/1"};
  const combined={sha:head,repository:{full_name:repo},total_count:1,statuses:[status]};
  verifyStatusReadback(status,combined,head,status.state,status.description,status.target_url);
  const statusCases=[
    x=>x.combined.sha="b".repeat(40),
    x=>x.combined.statuses=[],
    x=>x.combined.statuses[0].id=13,
    x=>x.combined.statuses[0].state="failure",
    x=>x.combined.total_count=2,
    x=>x.created.context=context.replace(/-staging$/,""),
    x=>x.combined.repository.full_name="other/repo"
  ];
  for(const mutate of statusCases){
    const x=JSON.parse(JSON.stringify({created:status,combined}));mutate(x);let rejected=false;
    try{verifyStatusReadback(x.created,x.combined,head,status.state,status.description,status.target_url)}catch{rejected=true}
    need(rejected,"SELFTEST_STATUS_ACCEPTED");
  }
  const check={id:jobId,name:"foundation",app:{id:15368},head_sha:head,status:"completed",conclusion:"success",started_at:"2026-12-06T10:00:00Z",details_url:"https://github.com/"+repo+"/actions/runs/"+runId+"/job/"+jobId};
  const checks={total_count:1,check_runs:[check]};
  const run={id:runId,path:".github/workflows/domain-ci.yml",event:"pull_request",head_sha:head,head_branch:branch,repository:{full_name:repo},head_repository:{full_name:repo},status:"completed",conclusion:"success",run_attempt:1};
  const selected=selectRequiredCheck(checks,"foundation",head,branch);
  const jobs={total_count:1,jobs:[{id:jobId,name:"foundation",run_id:runId,run_attempt:1,head_sha:head,status:"completed",conclusion:"success"}]};
  verifyRequiredWorkflowRun(run,jobs,selected,"foundation",head,branch);
  const cases=[
    ["missing",x=>x.checks={total_count:0,check_runs:[]}],
    ["truncated",x=>x.checks.total_count=2],
    ["skipped",x=>x.checks.check_runs[0].conclusion="skipped"],
    ["failed",x=>x.checks.check_runs[0].conclusion="failure"],
    ["wrong-head",x=>x.checks.check_runs[0].head_sha="b".repeat(40)],
    ["wrong-app",x=>x.checks.check_runs[0].app.id=999],
    ["missing-url",x=>delete x.checks.check_runs[0].details_url],
    ["missing-timestamp",x=>delete x.checks.check_runs[0].started_at],
    ["wrong-job-id",x=>x.checks.check_runs[0].id=999],
    ["latest-skipped",x=>{x.checks.total_count=2;x.checks.check_runs.push({...x.checks.check_runs[0],id:457,conclusion:"skipped",started_at:"2026-12-06T10:01:00Z",details_url:"https://github.com/"+repo+"/actions/runs/"+runId+"/job/457"})}],
    ["wrong-run-path",x=>x.run.path=".github/workflows/attacker.yml"],
    ["wrong-job-attempt",x=>x.jobs.jobs[0].run_attempt=2],
    ["wrong-job-sha",x=>x.jobs.jobs[0].head_sha="b".repeat(40)],
    ["skipped-job",x=>x.jobs.jobs[0].conclusion="skipped"],
    ["wrong-run-event",x=>x.run.event="push"],
    ["wrong-run-sha",x=>x.run.head_sha="b".repeat(40)],
    ["wrong-run-branch",x=>x.run.head_branch="attacker"],
    ["run-skipped",x=>x.run.conclusion="skipped"],
    ["run-in-progress",x=>x.run.status="in_progress"],
    ["wrong-repository",x=>x.run.head_repository.full_name="attacker/repo"]
  ];
  for(const [name,mutate] of cases){
    const x=JSON.parse(JSON.stringify({checks,run,jobs}));mutate(x);let rejected=false;
    try{const n=selectRequiredCheck(x.checks,"foundation",head,branch);verifyRequiredWorkflowRun(x.run,x.jobs,n,"foundation",head,branch)}catch{rejected=true}
    if(!rejected)throw Error("SELFTEST_ACCEPTED_"+name);
  }
  return {valid:2,rejected:cases.length+statusCases.length};
}
function runVerifier(profile,pr){
  try{
    return JSON.parse(execFileSync(process.execPath,["scripts/validation/peos-protected-evidence.mjs","verify",String(pr),profile.main,profile.head,profile.merge,profile.source,String(profile.e2e),String(profile.custody)],{encoding:"utf8",stdio:["ignore","pipe","pipe"],timeout:480000,maxBuffer:1024*1024,env:childEnv}));
  }catch{throw Error("PROTECTED_EVIDENCE_REJECTED")}
}
async function main(){
  need(process.env.GITHUB_REPOSITORY===repo&&process.env.GITHUB_EVENT_NAME==="workflow_dispatch"&&process.env.GITHUB_REF==="refs/heads/main","UNTRUSTED_EXECUTOR");
  need(sha(process.env.GITHUB_SHA)&&sha(process.env.GITHUB_WORKFLOW_SHA)&&process.env.GITHUB_WORKFLOW_REF===repo+"/.github/workflows/peos-protected-admission.yml@refs/heads/main","EXECUTOR_IDENTITY_REJECTED");
  const mode=process.env.PEOS_MODE;
  need(mode==="verify-only","MERGE_DISABLED_PENDING_LIVE_ATTESTATION");
  const checked=execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8",stdio:["ignore","pipe","pipe"],env:childEnv}).trim();
  need(checked===process.env.GITHUB_WORKFLOW_SHA&&checked===process.env.GITHUB_SHA,"TRUSTED_CHECKOUT_CHANGED");
  const pr=Number(process.env.PEOS_PR_NUMBER||38);
  need(id(pr)&&pr===38,"PR_NOT_ALLOWLISTED");
  const profile=JSON.parse(process.env.PEOS_PROFILE_JSON||"null");
  need(profile&&profile.pr===pr&&[profile.main,profile.head,profile.merge,profile.source].every(sha)&&[profile.e2e,profile.custody].every(id)&&profile.e2e!==profile.custody,"MISSING_APPROVED_PROFILE");
  const mainSha=gh("/commits/main").sha;
  need(mainSha===process.env.GITHUB_SHA&&profile.main===mainSha,"MAIN_SHA_MISMATCH");
  const p=gh("/pulls/"+pr);
  need(p.number===pr&&p.state==="open"&&p.draft===false&&p.base?.ref==="main"&&p.base?.sha===mainSha&&p.base?.repo?.full_name===repo&&p.head?.repo?.full_name===repo&&sha(p.head?.sha)&&sha(p.merge_commit_sha),"PR_NOT_ELIGIBLE");
  head=p.head.sha;merge=p.merge_commit_sha;
  need(profile.head===head&&profile.merge===merge,"PROFILE_SHA_MISMATCH");
  const checks=gh("/commits/"+head+"/check-runs?per_page=100");
  const requiredRunIds=[];
  for(const name of ["foundation","infrastructure-tooling"]){
    const selected=selectRequiredCheck(checks,name,head,p.head.ref);
    const run=gh("/actions/runs/"+selected.runId);
    const jobs=gh("/actions/runs/"+selected.runId+"/jobs?per_page=100");
    verifyRequiredWorkflowRun(run,jobs,selected,name,head,p.head.ref);
    requiredRunIds.push(selected.runId);
  }
  need(new Set(requiredRunIds).size===1,"REQUIRED_CHECKS_NOT_FROM_SAME_RUN");
  token=await appToken();
  await publish("pending","Protected admission verification in progress");
  const out=runVerifier(profile,pr);
  need(out.result==="PASS_PROTECTED_EVIDENCE_ONLY"&&out.pr===pr&&out.main===mainSha&&out.head===head&&out.merge===merge&&out.migration_source===profile.source&&out.e2e_run===profile.e2e&&out.custody_run===profile.custody,"EVIDENCE_BINDING_REJECTED");
  need(Number.isFinite(Date.parse(out.expires_at))&&Date.parse(out.expires_at)>Date.now(),"EVIDENCE_EXPIRED");
  const latest=gh("/pulls/"+pr),latestMain=gh("/commits/main");
  need(latestMain.sha===mainSha&&latest.state==="open"&&latest.draft===false&&latest.base.sha===mainSha&&latest.head.sha===head&&latest.merge_commit_sha===merge,"PR_CHANGED_DURING_VERIFICATION");
  need(Date.parse(out.expires_at)>Date.now(),"EVIDENCE_EXPIRED_BEFORE_STATUS");
  await publish("success","STAGING only; evidence expires "+out.expires_at);
  console.log("PASS_STAGING_EVIDENCE_ONLY pr="+pr+" head="+head+" expires_at="+out.expires_at);
}
try{if(process.argv[2]==="selftest")console.log(JSON.stringify(selftest()));else await main();}
catch(e){
  if(token&&head){try{await publish("failure","HOLD: protected admission rejected")}catch{console.error("STATUS_PUBLICATION_FAILED");}}
  const msg=e?.message;
  console.error("HOLD "+(/^[A-Z0-9_]{1,100}$/.test(msg||"")?msg:"PROTECTED_ADMISSION_FAILED"));
  process.exitCode=1;
}
