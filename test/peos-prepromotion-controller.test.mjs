import test from "node:test";
import assert from "node:assert/strict";
import {verifyExecutor,verifyProtection,verifyAuthorization,verifyRun,verifyAliasAndOrigin,verifyReadback} from "../scripts/e2e/prepromotion-controller.mjs";
import {permanentNeonProfile} from "../scripts/e2e/permanent-neon-contract.mjs";
const repo="alexoaraujo/sistema-agenciador",environment="AGENCY-P2-PrePromotion-Identity",project="prj_I7D83LpNZQRk3i2ljbeiCFNqTCkx",alias="sistema-agenciador-peos-p2-git-preview-aoa4.vercel.app";
const p=permanentNeonProfile("preview"),e={main:"a".repeat(40),candidate:"b".repeat(40),merge:"c".repeat(40),pr:100,deployment:"dpl_Test",runId:42,attempt:1};
const now=Date.parse("2026-12-09T13:15:00Z");
const canonical=a=>JSON.stringify(Object.fromEntries(Object.keys(a).sort().map(k=>[k,a[k]])));
const auth=()=>({version:1,environment,repository:repo,...e,project,neonProject:p.project,neonBranch:p.branch,neonEndpoint:p.endpoint,alias,issuedAt:"2026-12-09T13:00:00Z",expiresAt:"2026-12-09T14:00:00Z",revoked:false});
const context=()=>({GITHUB_REPOSITORY:repo,GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/main",GITHUB_WORKFLOW_REF:repo+"/.github/workflows/peos-prepromotion-identity.yml@refs/heads/main",GITHUB_SHA:e.main,GITHUB_WORKFLOW_SHA:e.main,GITHUB_RUN_ID:"42",GITHUB_RUN_ATTEMPT:"1"});
function fixture(){
 const tree={sha:"d".repeat(40)},deployment={id:e.deployment,projectId:project,readyState:"READY",target:null,url:"sistema-agenciador-peos-p2-4k7cxktbq-aoa4.vercel.app",meta:{githubCommitRef:"preview",githubCommitSha:e.candidate}};
 return {main:{ref:"refs/heads/main",object:{sha:e.main}},preview:{ref:"refs/heads/preview",object:{sha:e.candidate}},
 pr:{number:e.pr,state:"open",draft:false,mergeable:true,merge_commit_sha:e.merge,base:{ref:"main",sha:e.main,repo:{full_name:repo}},head:{ref:"preview",sha:e.candidate,repo:{full_name:repo}}},
 candidateCommit:{sha:e.candidate,tree:{...tree}},mergeCommit:{sha:e.merge,tree:{...tree},parents:[{sha:e.main},{sha:e.candidate}]},
 deployment,originLookup:structuredClone(deployment),aliases:{aliases:[{alias}]},
 environment:{name:environment,can_admins_bypass:false,protection_rules:[{type:"branch_policy"},{type:"required_reviewers",prevent_self_review:false,reviewers:[{type:"User",reviewer:{id:325264809}}]},{type:"wait_timer",wait_timer:60}],deployment_branch_policy:{custom_branch_policies:true,protected_branches:false}},
 policies:{total_count:1,branch_policies:[{name:"main",type:"branch"}]},
 run:{id:e.runId,run_attempt:e.attempt,event:"workflow_dispatch",head_branch:"main",head_sha:e.main,path:".github/workflows/peos-prepromotion-identity.yml",status:"in_progress",repository:{full_name:repo},head_repository:{full_name:repo}},
 authorization:{value:canonical(auth())},neonBranch:{id:p.branch,project_id:p.project,parent_id:p.parent,name:"preview",default:false,current_state:"ready",expires_at:null},
 neonEndpoint:{id:p.endpoint,project_id:p.project,branch_id:p.branch,host:p.host,type:"read_write",disabled:false}};
}
test("readback only, never admission",()=>{const d=fixture(),out=verifyReadback(d,e,d.authorization.value,now);assert.equal(out.operationalAdmission,"NOT_ATTESTED");assert.equal(out.mergeAuthorized,false)});
test("trusted executor shape",()=>assert.equal(verifyExecutor(context(),e.main).runId,42));
for(const [name,mutate] of [["wrong ref",x=>x.GITHUB_REF="refs/heads/development"],["wrong event",x=>x.GITHUB_EVENT_NAME="pull_request"],["wrong workflow",x=>x.GITHUB_WORKFLOW_REF="other"],["wrong workflow SHA",x=>x.GITHUB_WORKFLOW_SHA=e.candidate],["wrong attempt",x=>x.GITHUB_RUN_ATTEMPT="0"]])test("reject "+name,()=>{const x=context();mutate(x);assert.throws(()=>verifyExecutor(x,e.main))});
for(const [name,mutate] of [["revoked",a=>a.revoked=true],["wrong deployment",a=>a.deployment="dpl_Other"],["wrong candidate",a=>a.candidate=e.main],["wrong run",a=>a.runId=43],["wrong attempt",a=>a.attempt=2],["future issuance",a=>a.issuedAt="2026-12-09T13:16:00Z"],["expired",a=>a.expiresAt="2026-12-09T13:14:00Z"],["too little validity",a=>a.expiresAt="2026-12-09T13:20:00Z"],["too long",a=>a.expiresAt="2026-12-09T14:00:01Z"],["bad date",a=>a.expiresAt="2026-12-09T14:00:00.000Z"],["wrong database branch",a=>a.neonBranch="other"],["extra field",a=>a.extra=1]])test("reject auth "+name,()=>{const a=auth();mutate(a);const raw=canonical(a);assert.throws(()=>verifyAuthorization(raw,raw,e,now))});
test("reject missing or changed authorization",()=>assert.throws(()=>verifyAuthorization(canonical(auth()),undefined,e,now)));
test("reject duplicate JSON fields",()=>{const raw=canonical(auth()).replace('"version":1','"version":1,"version":1');assert.throws(()=>verifyAuthorization(raw,raw,e,now))});
for(const [name,mutate] of [["bypass",d=>d.environment.can_admins_bypass=true],["reviewer removed",d=>d.environment.protection_rules=[]],["wrong branch policy",d=>d.policies.branch_policies[0].name="preview"],["wrong run",d=>d.run.run_attempt=2],["fork run",d=>d.run.head_repository.full_name="other/repo"],["missing alias",d=>d.aliases.aliases=[]],["origin mismatch",d=>d.originLookup.id="dpl_Other"],["neon endpoint mismatch",d=>d.neonEndpoint.id="ep-other"],["main moved",d=>d.main.object.sha=e.candidate]])test("reject readback "+name,()=>{const d=fixture();const raw=d.authorization.value;mutate(d);assert.throws(()=>verifyReadback(d,e,raw,now))});

test("observed 60-minute timer protection is accepted without operational admission",()=>{const d=fixture();assert.doesNotThrow(()=>verifyProtection(d.environment,d.policies));assert.equal(verifyReadback(d,e,d.authorization.value,now).operationalAdmission,"NOT_ATTESTED")});
for(const [label,mutate] of [
 ["missing timer",rules=>rules.splice(rules.findIndex(r=>r.type==="wait_timer"),1)],
 ["duplicate timer",rules=>rules.push({type:"wait_timer",wait_timer:60})],
 ["zero timer",rules=>rules.find(r=>r.type==="wait_timer").wait_timer=0],
 ["shorter timer",rules=>rules.find(r=>r.type==="wait_timer").wait_timer=59],
 ["different longer timer",rules=>rules.find(r=>r.type==="wait_timer").wait_timer=61],
 ["string timer",rules=>rules.find(r=>r.type==="wait_timer").wait_timer="60"],
 ["unknown rule",rules=>rules.push({type:"custom_rule"})],
 ["duplicate branch policy",rules=>rules.push({type:"branch_policy"})],
 ["duplicate reviewer",rules=>rules.push(structuredClone(rules.find(r=>r.type==="required_reviewers")))]
])test("reject protection "+label,()=>{const d=fixture();mutate(d.environment.protection_rules);assert.throws(()=>verifyProtection(d.environment,d.policies))});
