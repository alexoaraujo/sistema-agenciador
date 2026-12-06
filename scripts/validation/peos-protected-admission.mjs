#!/usr/bin/env node
// Trusted, maintainer-dispatched merge controller. Candidate code is never checked out or executed.
import {execFileSync} from "node:child_process";
import {createSign} from "node:crypto";
const repo="alexoaraujo/sistema-agenciador",context="peos-protected-admission";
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
  const t=await api("/app/installations/"+installation+"/access_tokens",jwt,{repositories:["sistema-agenciador"],permissions:{contents:"write",statuses:"write"}});
  need(typeof t.token==="string"&&t.permissions?.contents==="write"&&t.permissions?.statuses==="write","APP_TOKEN_REJECTED");
  return t.token;
}
let token,head,merge,mergeCompleted=false;
async function publish(state,description){
  need(token&&sha(head),"STATUS_BINDING_MISSING");
  const target="https://github.com/"+repo+"/actions/runs/"+process.env.GITHUB_RUN_ID;
  const v=await api("/repos/"+repo+"/statuses/"+head,token,{state,context,description,target_url:target});
  need(v.sha===head&&v.state===state&&v.context===context,"STATUS_READBACK_MISMATCH");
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
  return {valid:1,rejected:cases.length};
}
function runVerifier(profile,pr){
  try{
    return JSON.parse(execFileSync(process.execPath,["scripts/validation/peos-protected-evidence.mjs","verify",String(pr),profile.main,profile.head,profile.merge,profile.source,String(profile.e2e),String(profile.custody)],{encoding:"utf8",stdio:["ignore","pipe","pipe"],timeout:480000,maxBuffer:1024*1024,env:childEnv}));
  }catch{throw Error("PROTECTED_EVIDENCE_REJECTED")}
}
async function main(){
  need(process.env.GITHUB_REPOSITORY===repo&&process.env.GITHUB_EVENT_NAME==="workflow_dispatch"&&process.env.GITHUB_REF==="refs/heads/main","UNTRUSTED_EXECUTOR");
  need(sha(process.env.GITHUB_SHA)&&sha(process.env.GITHUB_WORKFLOW_SHA)&&process.env.GITHUB_WORKFLOW_REF===repo+"/.github/workflows/peos-protected-admission.yml@refs/heads/main","EXECUTOR_IDENTITY_REJECTED");
  const checked=execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8",stdio:["ignore","pipe","pipe"]}).trim();
  need(checked===process.env.GITHUB_WORKFLOW_SHA,"TRUSTED_CHECKOUT_CHANGED");
  const workflowAncestry=gh("/compare/"+process.env.GITHUB_WORKFLOW_SHA+"..."+process.env.GITHUB_SHA);
  need(workflowAncestry.status==="ahead"||workflowAncestry.status==="identical","UNTRUSTED_WORKFLOW_REVISION");
  const mode=process.env.PEOS_MODE;
  need(mode==="verify-only"||mode==="merge","INVALID_CONTROLLER_MODE");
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
  await publish("success","Fresh exact-SHA evidence valid until "+out.expires_at);
  if(mode==="verify-only"){
    console.log("PASS_PROTECTED_ADMISSION_VERIFIED_NO_MERGE pr="+pr+" head="+head+" expires_at="+out.expires_at);
    return;
  }
  // Re-read immediately before merge. The API also requires the exact PR head SHA.
  const beforeMerge=gh("/pulls/"+pr),mainBeforeMerge=gh("/commits/main");
  need(mainBeforeMerge.sha===mainSha&&beforeMerge.state==="open"&&beforeMerge.draft===false&&beforeMerge.base.sha===mainSha&&beforeMerge.head.sha===head&&beforeMerge.merge_commit_sha===merge,"PR_CHANGED_BEFORE_MERGE");
  need(Date.parse(out.expires_at)>Date.now(),"EVIDENCE_EXPIRED_AT_MERGE");
  const result=await api("/repos/"+repo+"/pulls/"+pr+"/merge",token,{sha:head,merge_method:"merge"},"PUT");
  need(result.merged===true&&sha(result.sha),"MERGE_NOT_CONFIRMED");
  mergeCompleted=true;
  const mergedPr=gh("/pulls/"+pr);
  need(mergedPr.state==="closed"&&mergedPr.merged===true&&mergedPr.head?.sha===head&&mergedPr.base?.ref==="main"&&mergedPr.merge_commit_sha===result.sha,"MERGE_READBACK_MISMATCH");
  console.log("PASS_PROTECTED_ADMISSION_MERGED pr="+pr+" head="+head+" merge_commit="+result.sha+" evidence_expires_at="+out.expires_at);
}
try{if(process.argv[2]==="selftest")console.log(JSON.stringify(selftest()));else await main();}
catch(e){
  if(token&&head&&!mergeCompleted){try{await publish("failure","HOLD: protected admission rejected")}catch{console.error("STATUS_PUBLICATION_FAILED");}}
  const msg=e?.message;
  console.error("HOLD "+(/^[A-Z0-9_]{1,100}$/.test(msg||"")?msg:"PROTECTED_ADMISSION_FAILED"));
  process.exitCode=1;
}
