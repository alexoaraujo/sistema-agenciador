#!/usr/bin/env node
// Merge-queue admission: runs on the merge-group SHA and revalidates evidence at the merge boundary.
import {execFileSync} from "node:child_process";
import {readFileSync} from "node:fs";
const repo="alexoaraujo/sistema-agenciador";
const sha=x=>typeof x==="string"&&/^[0-9a-f]{40}$/.test(x);
const positive=x=>Number.isSafeInteger(x)&&x>0;
const need=(ok,code)=>{if(!ok)throw Error(code)};
function validateEnvelope(event,env,profile){
  need(env.GITHUB_REPOSITORY===repo&&env.GITHUB_EVENT_NAME==="merge_group","UNTRUSTED_MERGE_GROUP_EVENT");
  need(event?.action==="checks_requested"&&event.repository?.full_name===repo,"MERGE_GROUP_EVENT_REJECTED");
  const g=event.merge_group;
  need(g&&g.base_ref==="refs/heads/main"&&sha(g.base_sha)&&sha(g.head_sha)&&g.head_sha===env.GITHUB_SHA&&g.head_ref===env.GITHUB_REF,"MERGE_GROUP_SHA_OR_BASE_MISMATCH");
  const m=g.head_ref.match(/^refs\/heads\/gh-readonly-queue\/main\/pr-([1-9][0-9]*)-([0-9a-f]{40})$/);
  need(m,"MERGE_GROUP_REF_FORMAT_REJECTED");
  const pr=Number(m[1]),head=m[2];
  need(positive(pr)&&sha(head),"MERGE_GROUP_CANDIDATE_INVALID");
  need(profile&&profile.pr===pr&&profile.main===g.base_sha&&profile.head===head&&[profile.main,profile.head,profile.merge,profile.source].every(sha)&&[profile.e2e,profile.custody].every(positive)&&profile.e2e!==profile.custody,"PROFILE_BINDING_REJECTED");
  need(sha(env.GITHUB_WORKFLOW_SHA)&&env.GITHUB_WORKFLOW_REF===repo+"/.github/workflows/peos-protected-admission-merge-group.yml@refs/heads/main","UNTRUSTED_WORKFLOW_REVISION");
  return {pr,main:g.base_sha,head,group:g.head_sha,ref:g.head_ref};
}
function validateParents(commit,group,base,head){
  need(commit?.sha===group&&Array.isArray(commit.parents)&&commit.parents.length===2&&commit.parents[0]?.sha===base&&commit.parents[1]?.sha===head,"MERGE_GROUP_PARENT_BINDING_REJECTED");
}
function selftest(){
  const base="a".repeat(40),head="b".repeat(40),group="c".repeat(40),merge="d".repeat(40),source="e".repeat(40),pr=52;
  const ref="refs/heads/gh-readonly-queue/main/pr-"+pr+"-"+head;
  const profile={pr,main:base,head,merge,source,e2e:11,custody:12};
  const event={action:"checks_requested",repository:{full_name:repo},merge_group:{base_ref:"refs/heads/main",base_sha:base,head_sha:group,head_ref:ref}};
  const env={GITHUB_REPOSITORY:repo,GITHUB_EVENT_NAME:"merge_group",GITHUB_SHA:group,GITHUB_REF:ref,GITHUB_WORKFLOW_SHA:base,GITHUB_WORKFLOW_REF:repo+"/.github/workflows/peos-protected-admission-merge-group.yml@refs/heads/main"};
  const commit={sha:group,parents:[{sha:base},{sha:head}]};
  const result=validateEnvelope(event,env,profile);
  validateParents(commit,result.group,result.main,result.head);
  const cases=[
    ["wrong-repository",x=>x.event.repository.full_name="other/repo"],
    ["wrong-action",x=>x.event.action="destroyed"],
    ["wrong-event",x=>x.env.GITHUB_EVENT_NAME="workflow_dispatch"],
    ["missing-merge-group",x=>delete x.event.merge_group],
    ["wrong-base-ref",x=>x.event.merge_group.base_ref="refs/heads/develop"],
    ["wrong-base-sha",x=>x.event.merge_group.base_sha="f".repeat(40)],
    ["wrong-group-sha",x=>x.event.merge_group.head_sha="f".repeat(40)],
    ["wrong-env-sha",x=>x.env.GITHUB_SHA="f".repeat(40)],
    ["wrong-env-ref",x=>x.env.GITHUB_REF="refs/heads/main"],
    ["malformed-queue-ref",x=>x.event.merge_group.head_ref="refs/heads/gh-readonly-queue/main/pr-52"],
    ["wrong-workflow-sha",x=>x.env.GITHUB_WORKFLOW_SHA="not-a-sha"],
    ["wrong-workflow-ref",x=>x.env.GITHUB_WORKFLOW_REF="attacker/repo/.github/workflows/gate.yml@refs/heads/main"],
    ["missing-profile",x=>x.profile=null],
    ["wrong-profile-pr",x=>x.profile.pr=53],
    ["wrong-profile-base",x=>x.profile.main="f".repeat(40)],
    ["wrong-profile-head",x=>x.profile.head="f".repeat(40)],
    ["missing-e2e-run",x=>delete x.profile.e2e],
    ["duplicate-run-ids",x=>x.profile.custody=x.profile.e2e],
    ["wrong-group-commit",x=>x.commit.sha="f".repeat(40)],
    ["wrong-first-parent",x=>x.commit.parents[0].sha="f".repeat(40)],
    ["wrong-second-parent",x=>x.commit.parents[1].sha="f".repeat(40)],
    ["extra-parent",x=>x.commit.parents.push({sha:"f".repeat(40)})]
  ];
  let rejected=0;
  for(const [name,mutate] of cases){
    const x=JSON.parse(JSON.stringify({event,env,profile,commit}));
    mutate(x);let failed=false;
    try{const v=validateEnvelope(x.event,x.env,x.profile);validateParents(x.commit,v.group,v.main,v.head)}catch{failed=true}
    if(!failed)throw Error("SELFTEST_ACCEPTED_"+name);
    rejected++;
  }
  return {valid:1,rejected};
}
function gh(path){
  try{return JSON.parse(execFileSync("gh",["api","repos/"+repo+path],{encoding:"utf8",stdio:["ignore","pipe","pipe"],timeout:45000,maxBuffer:16*1024*1024}))}
  catch{throw Error("GITHUB_READBACK_FAILED")}
}
function run(){
  need(process.env.GITHUB_EVENT_PATH,"EVENT_PAYLOAD_MISSING");
  const event=JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH,"utf8"));
  const profile=JSON.parse(process.env.PEOS_PROFILE_JSON||"null");
  const binding=validateEnvelope(event,process.env,profile);
  const workflowAncestry=gh("/compare/"+process.env.GITHUB_WORKFLOW_SHA+"..."+binding.main);
  need(workflowAncestry.status==="ahead"||workflowAncestry.status==="identical","UNTRUSTED_WORKFLOW_REVISION");
  const pr=gh("/pulls/"+binding.pr);
  const main=gh("/commits/main");
  const group=gh("/commits/"+binding.group);
  need(main.sha===binding.main,"MAIN_MOVED_DURING_MERGE_GROUP");
  need(pr.number===binding.pr&&pr.state==="open"&&pr.base?.ref==="main"&&pr.base?.sha===binding.main&&pr.head?.sha===binding.head&&pr.base?.repo?.full_name===repo&&pr.head?.repo?.full_name===repo&&pr.merge_commit_sha===profile.merge,"PULL_REQUEST_BINDING_REJECTED");
  validateParents(group,binding.group,binding.main,binding.head);
  const out=JSON.parse(execFileSync(process.execPath,["scripts/validation/peos-protected-evidence.mjs","verify",String(binding.pr),binding.main,binding.head,profile.merge,profile.source,String(profile.e2e),String(profile.custody)],{encoding:"utf8",stdio:["ignore","pipe","pipe"],timeout:480000,maxBuffer:1024*1024}));
  need(out.result==="PASS_PROTECTED_EVIDENCE_ONLY"&&out.pr===binding.pr&&out.main===binding.main&&out.head===binding.head&&out.merge===profile.merge&&out.migration_source===profile.source&&out.e2e_run===profile.e2e&&out.custody_run===profile.custody,"PROTECTED_EVIDENCE_REJECTED");
  need(Number.isFinite(Date.parse(out.expires_at))&&Date.parse(out.expires_at)>Date.now(),"EVIDENCE_EXPIRED_AT_MERGE");
  const latest=gh("/pulls/"+binding.pr),latestMain=gh("/commits/main"),latestGroup=gh("/commits/"+binding.group);
  need(latest.state==="open"&&latest.head.sha===binding.head&&latest.base.sha===binding.main&&latest.merge_commit_sha===profile.merge&&latestMain.sha===binding.main,"MERGE_GROUP_BINDING_CHANGED");
  validateParents(latestGroup,binding.group,binding.main,binding.head);
  console.log("PASS_PROTECTED_ADMISSION_MERGE_GROUP pr="+binding.pr+" group_sha="+binding.group+" expires_at="+out.expires_at);
}
try{
  if(process.argv[2]==="selftest")console.log(JSON.stringify(selftest()));
  else if(process.argv.length===2)run();
  else throw Error("USAGE_SELFTEST_OR_MERGE_GROUP_EVENT");
}catch(e){
  const msg=e?.message;
  console.error("HOLD "+(/^[A-Z0-9_]{1,100}$/.test(msg||"")?msg:"MERGE_GROUP_ADMISSION_REJECTED"));
  process.exitCode=1;
}
