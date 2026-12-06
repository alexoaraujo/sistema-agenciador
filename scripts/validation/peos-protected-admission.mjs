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
  console.log("PASS_PROTECTED_ADMISSION_MERGED pr="+pr+" head="+head+" merge_commit="+result.sha+" evidence_expires_at="+out.expires_at);
}
try{await main();}
catch(e){
  if(token&&head&&!mergeCompleted){try{await publish("failure","HOLD: protected admission rejected")}catch{console.error("STATUS_PUBLICATION_FAILED");}}
  const msg=e?.message;
  console.error("HOLD "+(/^[A-Z0-9_]{1,100}$/.test(msg||"")?msg:"PROTECTED_ADMISSION_FAILED"));
  process.exitCode=1;
}
