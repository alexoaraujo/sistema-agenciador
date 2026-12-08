import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {appendFileSync} from "node:fs";
import {deploymentOrigin,previewBranchOrigin} from "../../lib/postmerge-runtime-binding.mjs";
import {postMergePreview as preview} from "./combined-candidates.mjs";
const repo="alexoaraujo/sistema-agenciador", project=preview.project, team="team_oZwyOnhX8Gfx4JNflFubUelo";
const anchor="a3cba2115130feafca8a6b33538133e3b6d6d994", historicalBase="92707b3e227259659e84aa45331b9c973bba7333", historicalHead="10b4e31f1b7a748651519671bc00253e24722275";
const workflow=repo+"/.github/workflows/peos-postmerge-e2e.yml@refs/heads/main";
const probeEnvironment="AGENCY-P2-PostMerge-Probe",probeWorkflow=repo+"/.github/workflows/peos-postmerge-probes.yml@refs/heads/main";
const sha=x=>typeof x==="string"&&/^[a-f0-9]{40}$/.test(x);
const need=(ok,code)=>{if(!ok)throw Error(code)};
function inputs(e,checkout,probe=false){
  need(e.GITHUB_REPOSITORY===repo&&e.GITHUB_EVENT_NAME==="workflow_dispatch"&&e.GITHUB_REF==="refs/heads/main"&&e.GITHUB_WORKFLOW_REF===(probe?probeWorkflow:workflow),"POSTMERGE_EXECUTOR_SCOPE_REJECTED");
  need(sha(e.APPROVED_SHA)&&e.APPROVED_SHA===e.GITHUB_SHA&&e.APPROVED_SHA===e.GITHUB_WORKFLOW_SHA&&e.APPROVED_SHA===checkout,"POSTMERGE_EXECUTOR_SHA_REJECTED");
  need(probe?e.CANDIDATE_PR==="postmerge-probe":e.CANDIDATE_PR==="postmerge"&&/^dpl_[A-Za-z0-9]+$/.test(e.DEPLOYMENT_ID||""),"POSTMERGE_INPUT_REJECTED");
}
function lineage(p,commit,comparison,current,previewRef,e,probe=false){
  need(p?.number===38&&p.state==="closed"&&p.merged===true&&p.merge_commit_sha===anchor&&p.head?.sha===historicalHead&&p.base?.ref==="main"&&p.head?.repo?.full_name===repo&&p.base?.repo?.full_name===repo,"POSTMERGE_HISTORY_REJECTED");
  need(commit?.sha===anchor&&JSON.stringify(commit.parents?.map(x=>x.sha))===JSON.stringify([historicalBase,historicalHead]),"POSTMERGE_PARENTS_REJECTED");
  need(comparison?.base_commit?.sha===anchor&&comparison.merge_base_commit?.sha===anchor&&comparison.behind_by===0&&["ahead","identical"].includes(comparison.status)&&Number.isSafeInteger(comparison.ahead_by)&&comparison.ahead_by>=0,"POSTMERGE_ANCESTRY_REJECTED");
  need(current?.ref==="refs/heads/main"&&current.object?.sha===e.APPROVED_SHA&&(probe||(previewRef?.ref==="refs/heads/"+preview.branch&&previewRef.object?.sha===e.APPROVED_SHA)),"POSTMERGE_REF_REJECTED");
}
function protection(env,policies,expected=preview.environment){
  const all=env?.protection_rules;
  need(Array.isArray(all)&&all.every(r=>r&&["required_reviewers","branch_policy"].includes(r.type))&&all.filter(r=>r.type==="branch_policy").length<=1,"POSTMERGE_UNKNOWN_OR_DUPLICATE_PROTECTION");
  const rules=all.filter(r=>r.type==="required_reviewers"),rule=rules[0];
  need(env?.name===expected&&env.can_admins_bypass===false&&rules.length===1&&rule.prevent_self_review===false&&rule.reviewers?.length===1&&rule.reviewers[0].type==="User"&&rule.reviewers[0].reviewer?.id===325264809&&env.deployment_branch_policy?.custom_branch_policies===true&&env.deployment_branch_policy?.protected_branches===false,"POSTMERGE_ENVIRONMENT_REJECTED");
  need(policies?.total_count===1&&policies.branch_policies?.length===1&&policies.branch_policies[0].name==="main"&&policies.branch_policies[0].type==="branch","POSTMERGE_MAIN_ONLY_REJECTED");
}
function binding(e,completion=false,now=Date.now()){
  need(previewBranchOrigin(e.APP_BASE_URL)!==null&&e.ENV_APPROVED_SHA===e.APPROVED_SHA&&e.ENV_DEPLOYMENT_ID===e.DEPLOYMENT_ID,"POSTMERGE_ENV_BINDING_REJECTED");
  const expiry=Date.parse(e.AGENCY_P2_LEASE_EXPIRES_AT||"");
  need(/^br-[a-z0-9-]{8,60}$/.test(e.AGENCY_P2_BRANCH_ID||"")&&e.AGENCY_P2_BRANCH_ID!=="br-muddy-sound-b6kuslay"&&/^ep-[a-z0-9-]{8,60}$/.test(e.AGENCY_P2_ENDPOINT_ID||"")&&e.AGENCY_P2_ENDPOINT_ID!=="ep-fragrant-poetry-b69sk7pk"&&e.AGENCY_P2_DB_HOST===e.AGENCY_P2_ENDPOINT_ID+".c-2.sa-east-1.aws.neon.tech"&&Number.isFinite(expiry)&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(e.AGENCY_P2_LEASE_EXPIRES_AT||"")&&new Date(expiry).toISOString()===e.AGENCY_P2_LEASE_EXPIRES_AT.replace("Z",".000Z")&&expiry-now>(completion?5:45)*60000&&expiry-now<=86400000,"POSTMERGE_LEASE_REJECTED");
}
function deployment(d,aliases,e){
  need(d?.id===e.DEPLOYMENT_ID&&d.projectId===project&&(d.target===null||d.target==="preview")&&d.readyState==="READY"&&d.meta?.githubCommitSha===e.APPROVED_SHA&&d.meta?.githubCommitRef===preview.branch,"POSTMERGE_PREVIEW_REJECTED");
  need(Array.isArray(aliases?.aliases)&&aliases.aliases.some(x=>(typeof x==="string"?x:x.alias)===new URL(e.APP_BASE_URL).hostname),"POSTMERGE_ALIAS_REJECTED");
}
function immutableOrigin(d,lookup,e){
  const origin=deploymentOrigin(d?.url);
  need(origin&&d.id===e.DEPLOYMENT_ID&&lookup?.id===d.id&&lookup.url===d.url&&lookup.projectId===project&&(lookup.target===null||lookup.target==="preview")&&lookup.readyState==="READY"&&lookup.meta?.githubCommitSha===e.APPROVED_SHA&&lookup.meta?.githubCommitRef===preview.branch,"POSTMERGE_IMMUTABLE_ORIGIN_REJECTED");
  return origin;
}
function variable(branchEnv,sharedEnv,key,expected,allowShared=false){
  let matches=branchEnv.filter(x=>x.key===key&&x.gitBranch===preview.branch&&x.target?.length===1&&x.target[0]==="preview");
  if(matches.length===0&&allowShared)matches=sharedEnv.filter(x=>x.key===key&&x.gitBranch==null&&x.target?.length===1&&x.target[0]==="preview");
  need(matches.length===1&&(expected===undefined||matches[0].value===expected),"POSTMERGE_PREVIEW_VARIABLE_REJECTED");
  return matches[0];
}
function configVariables(all,shared,e){
  for(const [k,v] of Object.entries({APP_BASE_URL:e.APP_BASE_URL,AGENCY_OPERATIONAL_API_ENABLED:"true",AGENCY_OPERATIONAL_APPROVED_SHA:e.APPROVED_SHA,AGENCY_OPERATIONAL_BRANCH_ID:e.AGENCY_P2_BRANCH_ID,AGENCY_OPERATIONAL_ENDPOINT_ID:e.AGENCY_P2_ENDPOINT_ID,AGENCY_OPERATIONAL_DB_HOST:e.AGENCY_P2_DB_HOST,AGENCY_DB_HOST:e.AGENCY_P2_DB_HOST,AGENCY_OPERATIONAL_LEASE_EXPIRES_AT:e.AGENCY_P2_LEASE_EXPIRES_AT}))variable(all,shared,k,v);
  for(const k of ["AUTH0_DOMAIN","AUTH0_ISSUER","AGENCY_OWNER_SUB"])variable(all,shared,k);
  for(const k of ["AUTH0_CLIENT_ID","AUTH0_CLIENT_SECRET","AUTH0_SECRET","DATABASE_URL"])need(["encrypted","sensitive"].includes(variable(all,shared,k,undefined,["AUTH0_CLIENT_ID","AUTH0_CLIENT_SECRET"].includes(k)).type),"POSTMERGE_SECRET_TYPE_REJECTED");
}
async function get(url,token){
  need(typeof token==="string"&&token.length>0,"POSTMERGE_TOKEN_MISSING");
  const res=await fetch(url,{headers:{authorization:"Bearer "+token,accept:"application/json"},redirect:"error",signal:AbortSignal.timeout(15000)});
  need(res.ok,"POSTMERGE_READBACK_FAILED");return res.json();
}
async function github(e,probe=false){
  const root="https://api.github.com/repos/"+repo;
  const read=path=>get(root+path,e.GH_TOKEN);
  const ep="/environments/"+(probe?probeEnvironment:preview.environment);
  const [p,commit,comparison,current,pr,env,policies]=await Promise.all([read("/pulls/38"),read("/git/commits/"+anchor),read("/compare/"+anchor+"..."+e.APPROVED_SHA),read("/git/ref/heads/main"),probe?Promise.resolve(null):read("/git/ref/heads/"+preview.branch),read(ep),read(ep+"/deployment-branch-policies?per_page=100")]);
  lineage(p,commit,comparison,current,pr,e,probe);protection(env,policies,probe?probeEnvironment:preview.environment);
  console.log(probe?"PASS_POSTMERGE_EXACT_MAIN_AND_PROBE_ENVIRONMENT":"PASS_POSTMERGE_EXACT_MAIN_PREVIEW_AND_PROTECTED_ENVIRONMENT");
  console.log("POSTMERGE_EXECUTOR_SHA: "+e.APPROVED_SHA);
  if(!probe)console.log("POSTMERGE_DEPLOYMENT_ID: "+e.DEPLOYMENT_ID);
}
async function vercel(e,completion){
  binding(e,completion);
  const q="?teamId="+team,root="https://api.vercel.com";
  const read=path=>get(root+path,e.VERCEL_READ_TOKEN);
  const [d,aliases,branch,shared]=await Promise.all([read("/v13/deployments/"+e.DEPLOYMENT_ID+q),read("/v2/deployments/"+e.DEPLOYMENT_ID+"/aliases"+q),read("/v9/projects/"+project+"/env"+q+"&gitBranch="+encodeURIComponent(preview.branch)+"&decrypt=false"),read("/v9/projects/"+project+"/env"+q+"&decrypt=false")]);
  deployment(d,aliases,e);
  need(Array.isArray(branch.envs)&&Array.isArray(shared.envs)&&!branch.pagination?.next&&!shared.pagination?.next,"POSTMERGE_ENV_INVENTORY_REJECTED");
  configVariables(branch.envs,shared.envs,e);
  need(deploymentOrigin(d.url),"POSTMERGE_IMMUTABLE_ORIGIN_REJECTED");
  const origin=immutableOrigin(d,await read("/v13/deployments/"+encodeURIComponent(d.url)+q),e);
  if(completion)need(e.BASE_URL===origin&&e.POSTMERGE_VERIFIED_ORIGIN===origin,"POSTMERGE_IMMUTABLE_ORIGIN_CHANGED");
  else {
    need(typeof e.GITHUB_ENV==="string"&&e.GITHUB_ENV.length>0,"POSTMERGE_RUNNER_ENV_MISSING");
    appendFileSync(e.GITHUB_ENV,"BASE_URL="+origin+"\nPOSTMERGE_VERIFIED_ORIGIN="+origin+"\n",{encoding:"utf8"});
  }
  console.log("PASS_POSTMERGE_IMMUTABLE_ORIGIN_READBACK");
  console.log("PASS_POSTMERGE_READY_PREVIEW_CONFIG_ONLY");
}
function selftest(){
  const e={GITHUB_REPOSITORY:repo,GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/main",GITHUB_WORKFLOW_REF:workflow,APPROVED_SHA:"a".repeat(40),GITHUB_SHA:"a".repeat(40),GITHUB_WORKFLOW_SHA:"a".repeat(40),CANDIDATE_PR:"postmerge",DEPLOYMENT_ID:"dpl_Test",ENV_APPROVED_SHA:"a".repeat(40),ENV_DEPLOYMENT_ID:"dpl_Test",APP_BASE_URL:"https://sistema-agenciador-peos-p2-git-peos-postmerge-preview-aoa4.vercel.app",AGENCY_P2_BRANCH_ID:"br-synthetic-123",AGENCY_P2_ENDPOINT_ID:"ep-synthetic-123",AGENCY_P2_DB_HOST:"ep-synthetic-123.c-2.sa-east-1.aws.neon.tech",AGENCY_P2_LEASE_EXPIRES_AT:"2026-12-07T12:00:00Z"};
  const now=Date.parse("2026-12-07T11:00:00Z"),p={number:38,state:"closed",merged:true,merge_commit_sha:anchor,head:{sha:historicalHead,repo:{full_name:repo}},base:{ref:"main",repo:{full_name:repo}}},commit={sha:anchor,parents:[{sha:historicalBase},{sha:historicalHead}]},cmp={base_commit:{sha:anchor},merge_base_commit:{sha:anchor},behind_by:0,status:"ahead",ahead_by:1},current={ref:"refs/heads/main",object:{sha:e.APPROVED_SHA}},ref={ref:"refs/heads/"+preview.branch,object:{sha:e.APPROVED_SHA}};
  const env={name:preview.environment,can_admins_bypass:false,protection_rules:[{type:"required_reviewers",prevent_self_review:false,reviewers:[{type:"User",reviewer:{id:325264809}}]}],deployment_branch_policy:{custom_branch_policies:true,protected_branches:false}},pol={total_count:1,branch_policies:[{name:"main",type:"branch"}]},d={id:e.DEPLOYMENT_ID,projectId:project,target:null,readyState:"READY",meta:{githubCommitSha:e.APPROVED_SHA,githubCommitRef:preview.branch}},aliases={aliases:[{alias:new URL(preview.origin).hostname}]};
  inputs(e,e.APPROVED_SHA);lineage(p,commit,cmp,current,ref,e);protection(env,pol);binding(e,false,now);deployment(d,aliases,e);
  let n=0;const reject=f=>{assert.throws(f);n++};
  const unique={...d,url:"sistema-agenciador-peos-p2-abc123456-aoa4.vercel.app"};
  assert.equal(immutableOrigin(unique,unique,e),"https://"+unique.url);
  reject(()=>immutableOrigin({...unique,url:new URL(preview.origin).hostname},unique,e));
  reject(()=>immutableOrigin(unique,{...unique,id:"dpl_Other"},e));
  reject(()=>immutableOrigin(unique,{...unique,url:"sistema-agenciador-other123-aoa4.vercel.app"},e));
  reject(()=>immutableOrigin(unique,{...unique,target:"production"},e));
  reject(()=>immutableOrigin(unique,{...unique,meta:{...unique.meta,githubCommitSha:"b".repeat(40)}},e));
  for(const x of [{GITHUB_REF:"refs/heads/other"},{GITHUB_EVENT_NAME:"pull_request"},{GITHUB_WORKFLOW_REF:"other"},{GITHUB_WORKFLOW_SHA:"b".repeat(40)},{CANDIDATE_PR:"38"}])reject(()=>inputs({...e,...x},e.APPROVED_SHA));
  reject(()=>inputs(e,"b".repeat(40)));reject(()=>lineage({...p,state:"open"},commit,cmp,current,ref,e));reject(()=>lineage({...p,merged:false},commit,cmp,current,ref,e));reject(()=>lineage({...p,merge_commit_sha:"b".repeat(40)},commit,cmp,current,ref,e));reject(()=>lineage(p,{...commit,parents:[...commit.parents].reverse()},cmp,current,ref,e));reject(()=>lineage(p,commit,{...cmp,behind_by:1},current,ref,e));reject(()=>lineage(p,commit,cmp,current,{...ref,object:{sha:"b".repeat(40)}},e));
  reject(()=>protection({...env,protection_rules:[...env.protection_rules,{type:"unknown"}]},pol));reject(()=>protection({...env,protection_rules:[...env.protection_rules,{type:"branch_policy"},{type:"branch_policy"}]},pol));protection({...env,protection_rules:[...env.protection_rules,{type:"branch_policy"}]},pol);
  reject(()=>protection({...env,can_admins_bypass:true},pol));reject(()=>protection({...env,protection_rules:[]},pol));reject(()=>protection(env,{...pol,branch_policies:[{name:"*",type:"branch"}]}));
  for(const x of [{APP_BASE_URL:"https://example.com"},{ENV_APPROVED_SHA:"b".repeat(40)},{AGENCY_P2_BRANCH_ID:"br-muddy-sound-b6kuslay"},{AGENCY_P2_ENDPOINT_ID:"ep-fragrant-poetry-b69sk7pk"},{AGENCY_P2_LEASE_EXPIRES_AT:"2026-12-07T11:00:00Z"}])reject(()=>binding({...e,...x},false,now));
  reject(()=>deployment({...d,target:"production"},aliases,e));reject(()=>deployment({...d,readyState:"CANCELED"},aliases,e));reject(()=>deployment({...d,meta:{...d.meta,githubCommitSha:"b".repeat(40)}},aliases,e));reject(()=>deployment(d,{aliases:[]},e));
  const v={key:"DATABASE_URL",gitBranch:preview.branch,target:["preview"],type:"sensitive"};assert.equal(variable([v],[],"DATABASE_URL"),v);reject(()=>variable([], [{...v,gitBranch:null}],"DATABASE_URL"));reject(()=>variable([{...v,target:["production","preview"]}],[],"DATABASE_URL"));reject(()=>variable([v,v],[],"DATABASE_URL"));
  const pe={...e,GITHUB_WORKFLOW_REF:probeWorkflow,CANDIDATE_PR:"postmerge-probe"};
  inputs(pe,e.APPROVED_SHA,true);lineage(p,commit,cmp,current,null,pe,true);protection({...env,name:probeEnvironment},pol,probeEnvironment);
  reject(()=>inputs(pe,e.APPROVED_SHA));reject(()=>inputs(e,e.APPROVED_SHA,true));reject(()=>protection(env,pol,probeEnvironment));reject(()=>lineage(p,commit,cmp,{...current,object:{sha:"b".repeat(40)}},null,pe,true));
  console.log(JSON.stringify({result:"PASS_POSTMERGE_CONTRACT_SYNTHETIC",rejected:n}));
}
try{
  const mode=process.argv[2];
  if(mode==="selftest")selftest();
  else{
    const e=process.env,checkout=execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8",stdio:["ignore","pipe","pipe"]}).trim();
    const probe=mode==="probe-inputs"||mode==="probe-github";
    inputs(e,checkout,probe);
    if(mode==="github"||mode==="probe-github")await github(e,probe);
    else if(mode==="vercel"||mode==="vercel-completion")await vercel(e,mode==="vercel-completion");
    else need(mode==="inputs"||mode==="probe-inputs","POSTMERGE_MODE_REJECTED");
  }
}catch(e){console.error("HOLD "+(/^[A-Z0-9_]{1,100}$/.test(e?.message||"")?e.message:"POSTMERGE_VALIDATION_FAILED"));process.exitCode=1;}
