import assert from "node:assert/strict";
import { callbackSelftest } from "./combined-callback.mjs";
const repo="alexoaraujo/sistema-agenciador";
import { reviewedCandidate } from "./combined-candidates.mjs";
const environmentFor=(candidate)=>reviewedCandidate(candidate).environment;
const project="prj_3vdcS8oG8Hp0UGdbFt6fgWbbeiEP";
const team="team_oZwyOnhX8Gfx4JNflFubUelo";
const sha=/^[a-f0-9]{40}$/;
const deployment=/^dpl_[A-Za-z0-9]+$/;
const check=(ok,code)=>{if(!ok)throw new Error(code)};
function inputs(e){
  reviewedCandidate(e.CANDIDATE_PR);
  check(e.GITHUB_REPOSITORY===repo && e.GITHUB_EVENT_NAME==="workflow_dispatch" && e.GITHUB_REF==="refs/heads/main","EXECUTOR_SCOPE_REJECTED");
  check(sha.test(e.APPROVED_SHA||"") && e.APPROVED_SHA===e.GITHUB_SHA,"EXECUTOR_SHA_REJECTED");
  check(sha.test(e.CANDIDATE_HEAD_SHA||"") && sha.test(e.CANDIDATE_MERGE_SHA||"") && deployment.test(e.DEPLOYMENT_ID||""),"CANDIDATE_INPUT_REJECTED");
}
function prContract(p,e){
  const {number,branch,baseRef,baseSha}=reviewedCandidate(e.CANDIDATE_PR);
  // GitHub may expose either the pinned historical base or the current target tip
  // in the PR payload. Both are accepted only as independently verified anchors.
  const baseBinding=baseRef!=="main" ||
    (sha.test(baseSha||"") && (p.base?.sha===baseSha || p.base?.sha===e.APPROVED_SHA));
  // PR38's historical Preview is tested independently of current-main mergeability.
  // Its exact pull/merge ref and two parent SHAs are verified below.
  const mergeabilityBinding=baseSha?true:p.mergeable===true;
  const mergeShaBinding=baseSha?true:p.merge_commit_sha===e.CANDIDATE_MERGE_SHA;
  const draftBinding=number!==38||p.draft===true;
  check(p.number===number && p.state==="open" && p.merged===false && draftBinding &&
    p.base?.ref===baseRef && p.base?.repo?.full_name===repo && baseBinding &&
    p.head?.ref===branch && p.head?.repo?.full_name===repo && p.head?.sha===e.CANDIDATE_HEAD_SHA &&
    mergeabilityBinding && mergeShaBinding,"CANDIDATE_EXACT_BINDING_REJECTED");
}
function ancestryContract(comparison,baseSha,code){
  check(comparison.base_commit?.sha===baseSha && comparison.merge_base_commit?.sha===baseSha &&
    comparison.status==="ahead" && Number.isInteger(comparison.ahead_by) && comparison.ahead_by>0 &&
    comparison.behind_by===0 && comparison.total_commits===comparison.ahead_by,code);
}
function mergeRefContract(ref,commit,number,approvedSha,headSha,mergeSha){
  check(ref.ref==="refs/pull/"+number+"/merge" && ref.object?.type==="commit" &&
    ref.object?.sha===mergeSha && commit.sha===mergeSha &&
    Array.isArray(commit.parents) && commit.parents.length===2 &&
    commit.parents[0]?.sha===approvedSha && commit.parents[1]?.sha===headSha,
    "CANDIDATE_MERGE_REF_REJECTED");
}
function protection(env,policies,expectedEnvironment){
  const reviewers=env.protection_rules?.filter(r=>r.type==="required_reviewers")||[];
  const reviewerRule=reviewers[0];
  check(env.name===expectedEnvironment && env.can_admins_bypass===false && reviewers.length===1 && reviewerRule?.reviewers?.length===1 &&
    reviewerRule.reviewers[0].type==="User" && reviewerRule.reviewers[0].reviewer?.id===325264809 &&
    reviewerRule.prevent_self_review===false &&
    env.deployment_branch_policy?.custom_branch_policies===true &&
    env.deployment_branch_policy?.protected_branches===false,"E2E_ENVIRONMENT_PROTECTION_REJECTED");
  check(policies.total_count===1 && policies.branch_policies?.length===1 &&
    policies.branch_policies[0].name==="main" && policies.branch_policies[0].type==="branch","E2E_MAIN_ONLY_POLICY_REJECTED");
}
function configured(e,phase="admission",now=Date.now()){
  const {origin:base,baseSha}=reviewedCandidate(e.CANDIDATE_PR);
  check(phase==="admission"||phase==="completion","E2E_LEASE_PHASE_REJECTED");
  const minimum=phase==="admission"?45*60*1000:0;
  const expectedEnvironmentSha=baseSha??e.CANDIDATE_HEAD_SHA;
  check(e.APP_BASE_URL===base && e.ENV_APPROVED_SHA===expectedEnvironmentSha &&
    e.ENV_MERGE_SHA===e.CANDIDATE_MERGE_SHA && e.ENV_DEPLOYMENT_ID===e.DEPLOYMENT_ID,"E2E_ENVIRONMENT_BINDING_REJECTED");
  const expiry=Date.parse(e.AGENCY_P2_LEASE_EXPIRES_AT||"");
  check(/^br-[a-z0-9-]{8,60}$/.test(e.AGENCY_P2_BRANCH_ID||"") && e.AGENCY_P2_BRANCH_ID!=="br-muddy-sound-b6kuslay" &&
    /^ep-[a-z0-9-]{8,60}$/.test(e.AGENCY_P2_ENDPOINT_ID||"") &&
    e.AGENCY_P2_DB_HOST===e.AGENCY_P2_ENDPOINT_ID+".c-2.sa-east-1.aws.neon.tech" &&
    Number.isFinite(expiry) && expiry-now>minimum && expiry-now<=24*60*60*1000,"E2E_LEASE_REJECTED");
}
function deploymentContract(d,aliases,e){
  const {branch,origin:base}=reviewedCandidate(e.CANDIDATE_PR);
  check(d.id===e.DEPLOYMENT_ID && d.projectId===project && (d.target===null||d.target==="preview") &&
    d.readyState==="READY" && d.meta?.githubCommitSha===e.CANDIDATE_HEAD_SHA && d.meta?.githubCommitRef===branch,
    "VERCEL_EXACT_DEPLOYMENT_REJECTED");
  check(Array.isArray(aliases.aliases)&&aliases.aliases.some(x=>(typeof x==="string"?x:x.alias)===new URL(base).hostname),"VERCEL_ALIAS_REJECTED");
}
async function get(url,token,code,github=false){
  check(typeof token==="string"&&token.length>0,code+"_TOKEN_MISSING");
  const headers={authorization:"Bearer "+token,accept:"application/json"};
  if(github)headers["x-github-api-version"]="2022-11-28";
  const r=await fetch(url,{headers,redirect:"error",signal:AbortSignal.timeout(15000)});
  check(r.ok,code+"_HTTP_"+r.status);
  return r.json();
}
function previewVariable(branchEnv,sharedEnv,key,branch,expected,allowShared=false){
  let matches=branchEnv.filter(x=>x.key===key&&x.gitBranch===branch&&x.target?.length===1&&x.target[0]==="preview");
  if(matches.length===0&&allowShared)matches=sharedEnv.filter(x=>x.key===key&&(x.gitBranch===undefined||x.gitBranch===null)&&x.target?.length===1&&x.target[0]==="preview");
  check(matches.length===1&&(expected===undefined||matches[0].value===expected),"PREVIEW_ENV_REJECTED_"+key);
  return matches[0];
}
async function github(e){
  inputs(e);
  const root="https://api.github.com/repos/"+repo;
  const read=(path,code)=>get(root+path,e.GH_TOKEN,code,true);
  const m=await read("/git/ref/heads/main","MAIN");
  check(m.object?.sha===e.APPROVED_SHA,"MAIN_MOVED");
  const candidate=reviewedCandidate(e.CANDIDATE_PR);
  prContract(await read("/pulls/"+candidate.number,"CANDIDATE_PR"),e);
  if(candidate.baseSha){
    const [candidateLineage,mainLineage,mergeRef,mergeCommit]=await Promise.all([
      read("/compare/"+candidate.baseSha+"..."+e.CANDIDATE_HEAD_SHA,"CANDIDATE_LINEAGE"),
      read("/compare/"+candidate.baseSha+"..."+e.APPROVED_SHA,"MAIN_LINEAGE"),
      read("/git/ref/pull/"+candidate.number+"/merge","CANDIDATE_MERGE_REF"),
      read("/commits/"+e.CANDIDATE_MERGE_SHA,"CANDIDATE_MERGE_COMMIT")
    ]);
    ancestryContract(candidateLineage,candidate.baseSha,"CANDIDATE_HISTORICAL_BASE_REJECTED");
    ancestryContract(mainLineage,candidate.baseSha,"MAIN_HISTORICAL_BASE_REJECTED");
    mergeRefContract(mergeRef,mergeCommit,candidate.number,e.APPROVED_SHA,e.CANDIDATE_HEAD_SHA,e.CANDIDATE_MERGE_SHA);
  }
  const envPath="/environments/"+environmentFor(e.CANDIDATE_PR);
  protection(await read(envPath,"ENVIRONMENT"),await read(envPath+"/deployment-branch-policies?per_page=100","POLICY"),environmentFor(e.CANDIDATE_PR));
  console.log("PASS_COMBINED_EXACT_PR_MAIN_AND_PROTECTED_ENVIRONMENT");
}
async function vercel(e,phase="admission"){
  inputs(e);configured(e,phase);
  const {branch,origin:base}=reviewedCandidate(e.CANDIDATE_PR);
  const query="?teamId="+team;
  const d=await get("https://api.vercel.com/v13/deployments/"+e.DEPLOYMENT_ID+query,e.VERCEL_READ_TOKEN,"DEPLOYMENT");
  const aliases=await get("https://api.vercel.com/v2/deployments/"+e.DEPLOYMENT_ID+"/aliases"+query,e.VERCEL_READ_TOKEN,"ALIAS");
  deploymentContract(d,aliases,e);
  const data=await get("https://api.vercel.com/v9/projects/"+project+"/env"+query+"&gitBranch="+encodeURIComponent(branch)+"&decrypt=false",e.VERCEL_READ_TOKEN,"PREVIEW_ENV");
  const sharedData=await get("https://api.vercel.com/v9/projects/"+project+"/env"+query+"&decrypt=false",e.VERCEL_READ_TOKEN,"SHARED_PREVIEW_ENV");
  const all=Array.isArray(data.envs)?data.envs:[];
  const shared=Array.isArray(sharedData.envs)?sharedData.envs:[];
  const value=(key,expected,allowShared=false)=>previewVariable(all,shared,key,branch,expected,allowShared);
  for(const [k,v] of Object.entries({APP_BASE_URL:base,AGENCY_OPERATIONAL_API_ENABLED:"true",AGENCY_OPERATIONAL_APPROVED_SHA:e.CANDIDATE_HEAD_SHA,AGENCY_OPERATIONAL_BRANCH_ID:e.AGENCY_P2_BRANCH_ID,AGENCY_OPERATIONAL_ENDPOINT_ID:e.AGENCY_P2_ENDPOINT_ID,AGENCY_OPERATIONAL_DB_HOST:e.AGENCY_P2_DB_HOST,AGENCY_DB_HOST:e.AGENCY_P2_DB_HOST,AGENCY_OPERATIONAL_LEASE_EXPIRES_AT:e.AGENCY_P2_LEASE_EXPIRES_AT}))value(k,v);
  for(const k of ["AUTH0_DOMAIN","AUTH0_ISSUER","AGENCY_OWNER_SUB"])value(k);
  // The Auth0 web client is shared by Vercel Preview deployments; only these two
  // Auth0 app credentials may inherit an unscoped Preview variable. Database,
  // owner identity, API enablement and lease bindings remain branch-scoped.
  check(["encrypted","sensitive"].includes(value("AUTH0_CLIENT_ID",undefined,true).type),"PREVIEW_SECRET_TYPE_REJECTED_AUTH0_CLIENT_ID");
  for(const k of ["AUTH0_CLIENT_SECRET","AUTH0_SECRET","DATABASE_URL"])check(["encrypted","sensitive"].includes(value(k,undefined,k==="AUTH0_CLIENT_SECRET").type),"PREVIEW_SECRET_TYPE_REJECTED_"+k);
  console.log("PASS_COMBINED_EXACT_READY_DEPLOYMENT_ALIAS_AND_PREVIEW_BINDING");
}
async function selftest(){
  for(const candidate of ["32","38"]){
  const {number,branch,baseRef,origin:base}=reviewedCandidate(candidate);
  const e={CANDIDATE_PR:candidate,GITHUB_REPOSITORY:repo,GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/main",APPROVED_SHA:"a".repeat(40),GITHUB_SHA:"a".repeat(40),CANDIDATE_HEAD_SHA:"b".repeat(40),CANDIDATE_MERGE_SHA:"c".repeat(40),DEPLOYMENT_ID:"dpl_Synthetic"};
  const candidateBaseSha=reviewedCandidate(candidate).baseSha;
  const p={number,state:"open",draft:candidate==="38",merged:false,mergeable:candidate==="38"?false:true,base:{ref:baseRef,sha:candidate==="38"?e.APPROVED_SHA:"a".repeat(40),repo:{full_name:repo}},head:{ref:branch,repo:{full_name:repo},sha:e.CANDIDATE_HEAD_SHA},merge_commit_sha:candidate==="38"?null:e.CANDIDATE_MERGE_SHA};
  const env={name:environmentFor(candidate),can_admins_bypass:false,protection_rules:[{type:"required_reviewers",prevent_self_review:false,reviewers:[{type:"User",reviewer:{id:325264809}}]}],deployment_branch_policy:{custom_branch_policies:true,protected_branches:false}};
  const policies={total_count:1,branch_policies:[{name:"main",type:"branch"}]};
  const d={id:e.DEPLOYMENT_ID,projectId:project,target:null,readyState:"READY",meta:{githubCommitSha:e.CANDIDATE_HEAD_SHA,githubCommitRef:branch}};
  const aliases={aliases:[{alias:new URL(base).hostname}]};
  inputs(e);prContract(p,e);protection(env,policies,environmentFor(candidate));deploymentContract(d,aliases,e);
  assert.throws(()=>inputs({...e,GITHUB_EVENT_NAME:"pull_request"}));
  assert.throws(()=>inputs({...e,GITHUB_REF:"refs/heads/other"}));
  assert.throws(()=>inputs({...e,APPROVED_SHA:"d".repeat(40)}));
  assert.throws(()=>prContract({...p,number:12},e));
  assert.throws(()=>inputs({...e,CANDIDATE_PR:"__proto__"}));
  assert.throws(()=>inputs({...e,CANDIDATE_PR:"36"}));
  assert.throws(()=>prContract({...p,head:{...p.head,ref:"unreviewed"}},e));
  assert.throws(()=>prContract({...p,head:{...p.head,repo:{full_name:"fork/repo"}}},e));
  if(candidate==="38"){
    // Exercise both GitHub PR payload representations: historical base and current main tip.
    prContract({...p,base:{...p.base,sha:candidateBaseSha}},e);
    assert.throws(()=>prContract({...p,base:{...p.base,sha:"d".repeat(40)}},e));
    const lineage={base_commit:{sha:candidateBaseSha},merge_base_commit:{sha:candidateBaseSha},status:"ahead",ahead_by:5,behind_by:0,total_commits:5};
    ancestryContract(lineage,candidateBaseSha,"CANDIDATE_HISTORICAL_BASE_REJECTED");
    ancestryContract(lineage,candidateBaseSha,"MAIN_HISTORICAL_BASE_REJECTED");
    assert.throws(()=>ancestryContract({...lineage,merge_base_commit:{sha:"d".repeat(40)}},candidateBaseSha,"CANDIDATE_HISTORICAL_BASE_REJECTED"));
    assert.throws(()=>ancestryContract({...lineage,behind_by:1},candidateBaseSha,"CANDIDATE_HISTORICAL_BASE_REJECTED"));
    assert.throws(()=>ancestryContract({...lineage,status:"diverged"},candidateBaseSha,"CANDIDATE_HISTORICAL_BASE_REJECTED"));
    const mergeRef={ref:"refs/pull/38/merge",object:{type:"commit",sha:e.CANDIDATE_MERGE_SHA}};
    const mergeCommit={sha:e.CANDIDATE_MERGE_SHA,parents:[{sha:e.APPROVED_SHA},{sha:e.CANDIDATE_HEAD_SHA}]};
    mergeRefContract(mergeRef,mergeCommit,38,e.APPROVED_SHA,e.CANDIDATE_HEAD_SHA,e.CANDIDATE_MERGE_SHA);
    assert.throws(()=>mergeRefContract(mergeRef,{...mergeCommit,parents:[{sha:candidateBaseSha},{sha:e.CANDIDATE_HEAD_SHA}]},38,e.APPROVED_SHA,e.CANDIDATE_HEAD_SHA,e.CANDIDATE_MERGE_SHA));
    assert.throws(()=>mergeRefContract({...mergeRef,object:{...mergeRef.object,sha:"d".repeat(40)}},mergeCommit,38,candidateBaseSha,e.CANDIDATE_HEAD_SHA,e.CANDIDATE_MERGE_SHA));
    assert.throws(()=>mergeRefContract(mergeRef,{...mergeCommit,parents:[{sha:"d".repeat(40)},{sha:e.CANDIDATE_HEAD_SHA}]},38,candidateBaseSha,e.CANDIDATE_HEAD_SHA,e.CANDIDATE_MERGE_SHA));
    assert.throws(()=>mergeRefContract(mergeRef,{...mergeCommit,sha:"d".repeat(40)},38,candidateBaseSha,e.CANDIDATE_HEAD_SHA,e.CANDIDATE_MERGE_SHA));
  }
  if(candidate==="32")assert.throws(()=>prContract({...p,merge_commit_sha:"d".repeat(40)},e));
  assert.throws(()=>protection({...env,protection_rules:[]},policies,environmentFor(candidate)));
  assert.throws(()=>protection({...env,name:"AGENCY-P2-Combined-E2E-WRONG"},policies,environmentFor(candidate)));
  assert.throws(()=>protection({...env,can_admins_bypass:true},policies,environmentFor(candidate)));
  assert.throws(()=>protection({...env,can_admins_bypass:undefined},policies,environmentFor(candidate)));
  assert.throws(()=>protection({...env,protection_rules:[{...env.protection_rules[0],prevent_self_review:true}]},policies,environmentFor(candidate)));
  assert.throws(()=>protection(env,{...policies,branch_policies:[{name:"*",type:"branch"}]},environmentFor(candidate)));
  assert.throws(()=>deploymentContract({...d,target:"production"},aliases,e));
  assert.throws(()=>deploymentContract(d,{aliases:[]},e));
  const binding={...e,APP_BASE_URL:base,ENV_APPROVED_SHA:reviewedCandidate(candidate).baseSha??e.CANDIDATE_HEAD_SHA,ENV_MERGE_SHA:e.CANDIDATE_MERGE_SHA,ENV_DEPLOYMENT_ID:e.DEPLOYMENT_ID,AGENCY_P2_BRANCH_ID:"br-synthetic-123",AGENCY_P2_ENDPOINT_ID:"ep-synthetic-123",AGENCY_P2_DB_HOST:"ep-synthetic-123.c-2.sa-east-1.aws.neon.tech",AGENCY_P2_LEASE_EXPIRES_AT:new Date(Date.now()+3600000).toISOString()};
  configured(binding);
  const branchEnv=[{key:"DATABASE_URL",gitBranch:branch,target:["preview"],type:"sensitive"}];
  const sharedEnv=[{key:"AUTH0_CLIENT_ID",target:["preview"],type:"sensitive"},{key:"AUTH0_CLIENT_SECRET",gitBranch:null,target:["preview"],type:"sensitive"}];
  assert.equal(previewVariable(branchEnv,sharedEnv,"DATABASE_URL",branch).key,"DATABASE_URL");
  assert.equal(previewVariable(branchEnv,sharedEnv,"AUTH0_CLIENT_ID",branch,undefined,true).key,"AUTH0_CLIENT_ID");
  assert.equal(previewVariable(branchEnv,sharedEnv,"AUTH0_CLIENT_SECRET",branch,undefined,true).key,"AUTH0_CLIENT_SECRET");
  assert.throws(()=>previewVariable(branchEnv,sharedEnv,"AUTH0_CLIENT_ID",branch));
  assert.throws(()=>previewVariable([],sharedEnv,"DATABASE_URL",branch,undefined,true));
  assert.throws(()=>previewVariable([],[], "AUTH0_CLIENT_SECRET",branch,undefined,true));
  assert.throws(()=>configured({...binding,APP_BASE_URL:"https://unreviewed.example"}));
  const now=Date.now();
  const nearlyExpired={...binding,AGENCY_P2_LEASE_EXPIRES_AT:new Date(now+60_000).toISOString()};
  assert.throws(()=>configured(nearlyExpired,"admission",now),/E2E_LEASE_REJECTED/);
  configured(nearlyExpired,"completion",now);
  assert.throws(()=>configured(nearlyExpired,"completion",now+60_000),/E2E_LEASE_REJECTED/);
  assert.throws(()=>configured(binding,"unexpected",now),/E2E_LEASE_PHASE_REJECTED/);
  assert.throws(()=>configured({...binding,AGENCY_P2_LEASE_EXPIRES_AT:new Date(Date.now()-1).toISOString()}));
  assert.throws(()=>configured({...binding,ENV_APPROVED_SHA:"d".repeat(40)}));
  assert.throws(()=>configured({...binding,AGENCY_P2_BRANCH_ID:"br-muddy-sound-b6kuslay"}));
  }
  await callbackSelftest();
  console.log("PASS_COMBINED_ADMISSION_SYNTHETIC");
  console.log("PASS_COMBINED_EXPLICIT_PR32_PR38_ALLOWLIST_SYNTHETIC");
}
try{
  const mode=process.argv[2];
  if(mode==="selftest")await selftest();
  else if(mode==="github")await github(process.env);
  else if(mode==="vercel")await vercel(process.env);
  else if(mode==="vercel-completion")await vercel(process.env,"completion");
  else throw new Error("MODE_REJECTED");
}catch(e){
  const message=typeof e?.message==="string"&&/^[A-Z0-9_]{1,120}$/.test(e.message)?e.message:"COMBINED_ADMISSION_FAILED";
  console.error(message);process.exitCode=1;
}
