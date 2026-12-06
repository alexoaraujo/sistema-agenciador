#!/usr/bin/env node
// Trusted main-only status publisher. Never executes a candidate checkout.
import {execFileSync} from "node:child_process";
import {createSign} from "node:crypto";
const repo="alexoaraujo/sistema-agenciador", context="peos-protected-admission-staging";
const sha=x=>typeof x==="string"&&/^[0-9a-f]{40}$/.test(x);
const id=x=>Number.isSafeInteger(x)&&x>0;
const need=(ok,msg)=>{if(!ok)throw Error(msg)};
// The App key is used only by this publisher, never by gh/git/the verifier.
const childEnv={...process.env};
delete childEnv.PEOS_APP_PRIVATE_KEY;
const read=path=>JSON.parse(execFileSync("gh",["api","repos/"+repo+path],{encoding:"utf8",stdio:["ignore","pipe","pipe"],timeout:30000,env:childEnv}));
async function api(path,token,body){
  const r=await fetch("https://api.github.com"+path,{method:"POST",headers:{Authorization:"Bearer "+token,Accept:"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28"},body:JSON.stringify(body),signal:AbortSignal.timeout(30000)});
  need(r.ok,"APP_API_FAILED");
  return r.json();
}
async function appToken(){
  const app=process.env.PEOS_APP_ID, installation=process.env.PEOS_INSTALLATION_ID,key=process.env.PEOS_APP_PRIVATE_KEY;
  need(/^[1-9][0-9]*$/.test(app||"")&&/^[1-9][0-9]*$/.test(installation||"")&&key,"APP_NOT_CONFIGURED");
  const b=x=>Buffer.from(JSON.stringify(x)).toString("base64url");
  const now=Math.floor(Date.now()/1000), data=b({alg:"RS256",typ:"JWT"})+"."+b({iat:now-60,exp:now+480,iss:app});
  const jwt=data+"."+createSign("RSA-SHA256").update(data).sign(key,"base64url");
  const t=await api("/app/installations/"+installation+"/access_tokens",jwt,{repositories:["sistema-agenciador"],permissions:{statuses:"write"}});
  need(typeof t.token==="string"&&t.permissions?.statuses==="write","APP_TOKEN_REJECTED");
  return t.token;
}
let token,head,merge;
async function publish(state,description){
  const target="https://github.com/"+repo+"/actions/runs/"+process.env.GITHUB_RUN_ID;
  need(sha(merge),"INVALID_STATUS_TARGET");
  const v=await api("/repos/"+repo+"/statuses/"+merge,token,{state,context,description,target_url:target});
  need(v.state===state&&v.context===context,"STATUS_READBACK_MISMATCH");
}
try{
  need(process.env.GITHUB_REPOSITORY===repo&&process.env.GITHUB_REF==="refs/heads/main"&&process.env.GITHUB_EVENT_NAME==="workflow_dispatch","UNTRUSTED_EXECUTOR");
  const executor=process.env.GITHUB_SHA;
  need(sha(executor)&&process.env.GITHUB_WORKFLOW_SHA===executor&&/^[1-9][0-9]*$/.test(process.env.GITHUB_RUN_ID||""),"EXECUTOR_IDENTITY_REJECTED");
  const checked=execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8",stdio:["ignore","pipe","pipe"],timeout:30000,env:childEnv}).trim();
  const main=read("/commits/main").sha;
  need(checked===executor&&main===executor,"TRUSTED_CHECKOUT_CHANGED");
  const pr=Number(process.env.PEOS_PR_NUMBER||38);
  need(id(pr)&&pr===38,"INVALID_PR");
  const p=read("/pulls/"+pr);
  need(p.state==="open"&&p.base?.ref==="main"&&p.base.repo?.full_name===repo&&p.head?.repo?.full_name===repo&&sha(p.head.sha)&&sha(p.merge_commit_sha)&&p.base.sha===executor,"PR_NOT_ELIGIBLE");
  head=p.head.sha;merge=p.merge_commit_sha;
  token=await appToken();
  need(read("/commits/main").sha===executor,"TRUSTED_CHECKOUT_CHANGED");
  await publish("pending","Protected evidence verification in progress");
  const profile=JSON.parse(process.env.PEOS_PROFILE_JSON||"null");
  need(profile&&pr===38&&profile.pr===pr&&sha(merge)&&[profile.main,profile.head,profile.merge,profile.source].every(sha)&&[profile.e2e,profile.custody].every(id),"MISSING_APPROVED_PROFILE");
  need(profile.main===main&&profile.head===head&&profile.merge===merge&&p.base.sha===main,"PROFILE_SHA_MISMATCH");
  const out=JSON.parse(execFileSync(process.execPath,["scripts/validation/peos-protected-evidence.mjs","verify",String(pr),main,head,merge,profile.source,String(profile.e2e),String(profile.custody)],{encoding:"utf8",stdio:["ignore","pipe","pipe"],timeout:480000,maxBuffer:1024*1024,env:childEnv}));
  need(out.result==="PASS_PROTECTED_EVIDENCE_ONLY"&&out.pr===pr&&out.main===main&&out.head===head&&out.merge===merge&&out.migration_source===profile.source&&out.e2e_run===profile.e2e&&out.custody_run===profile.custody,"EVIDENCE_REJECTED");
  const latest=read("/pulls/"+pr);
  need(latest.state==="open"&&latest.head.sha===head&&latest.base.sha===main&&latest.merge_commit_sha===merge&&read("/commits/main").sha===main,"PR_CHANGED");
  need(Number.isFinite(Date.parse(out.expires_at))&&Date.parse(out.expires_at)>Date.now(),"EVIDENCE_EXPIRED");
  // A staging success is evidence-only, never the required admission context.
  await publish("success","Staging evidence verified only; NOT merge admission");
  console.log("PASS_STAGING_EVIDENCE_ONLY expires_at="+out.expires_at);
}catch(e){
  if(token&&head){try{await publish("failure","HOLD: protected admission not established")}catch{console.error("STATUS_PUBLICATION_FAILED");}}
  console.error("HOLD "+(/^[A-Z0-9_]{1,100}$/.test(e.message||"")?e.message:"VERIFICATION_FAILED"));
  process.exitCode=1;
}
