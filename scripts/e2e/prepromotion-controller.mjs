// Read-only prepromotion controller. No credentials in outputs; no status publishing.
// This code must be executed only from reviewed main in a manually approved Environment.
import {execFileSync} from "node:child_process";
import {pathToFileURL} from "node:url";
import {validatePrepromotionIdentity} from "./prepromotion-identity.mjs";
import {permanentNeonProfile,verifyPermanentNeonReadback} from "./permanent-neon-contract.mjs";

const REPO="alexoaraujo/sistema-agenciador", ENV="AGENCY-P2-PrePromotion-Identity";
const WORKFLOW=".github/workflows/peos-prepromotion-identity.yml";
const PROJECT="prj_I7D83LpNZQRk3i2ljbeiCFNqTCkx", TEAM="team_oZwyOnhX8Gfx4JNflFubUelo";
const ALIAS="sistema-agenciador-peos-p2-git-preview-aoa4.vercel.app";
const PROFILE=permanentNeonProfile("preview");
const KEY="PEOS_PREPROMOTION_AUTHORIZATION";
const need=(x,code)=>{if(!x)throw Error(code)};
const sha=x=>typeof x==="string"&&/^[a-f0-9]{40}$/.test(x);
const id=x=>Number.isSafeInteger(x)&&x>0;
const date=x=>typeof x==="string"&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(Date.parse(x)).toISOString()===x.replace("Z",".000Z")?Date.parse(x):NaN;
const fields=["version","environment","repository","main","candidate","merge","pr","deployment","project","neonProject","neonBranch","neonEndpoint","alias","runId","attempt","issuedAt","expiresAt","revoked"].sort();

export function verifyExecutor(e,checkout){
 need(e.GITHUB_REPOSITORY===REPO&&e.GITHUB_EVENT_NAME==="workflow_dispatch"&&
 e.GITHUB_REF==="refs/heads/main"&&e.GITHUB_WORKFLOW_REF===REPO+"/"+WORKFLOW+"@refs/heads/main","EXECUTOR_SCOPE_REJECTED");
 need(sha(checkout)&&e.GITHUB_SHA===checkout&&e.GITHUB_WORKFLOW_SHA===checkout,"EXECUTOR_SHA_REJECTED");
 need(/^[1-9][0-9]*$/.test(e.GITHUB_RUN_ID??"")&&/^[1-9][0-9]*$/.test(e.GITHUB_RUN_ATTEMPT??"")&&
 id(Number(e.GITHUB_RUN_ID))&&id(Number(e.GITHUB_RUN_ATTEMPT)),"EXECUTOR_RUN_REJECTED");
 return {main:checkout,runId:Number(e.GITHUB_RUN_ID),attempt:Number(e.GITHUB_RUN_ATTEMPT)};
}
export function verifyProtection(env,policies){
 const rules=env?.protection_rules;
 need(env?.name===ENV&&env.can_admins_bypass===false&&Array.isArray(rules)&&
 rules.every(r=>["required_reviewers","branch_policy","wait_timer"].includes(r?.type))&&
 rules.filter(r=>r.type==="branch_policy").length<=1,"ENVIRONMENT_REJECTED");
 const timers=rules.filter(r=>r.type==="wait_timer");
 // Preserve the Environment delay observed in the maintainer readback.
 need(timers.length===1&&timers[0].wait_timer===60,"WAIT_TIMER_POLICY_REJECTED");
 const reviewers=rules.filter(r=>r.type==="required_reviewers");
 need(reviewers.length===1&&reviewers[0].prevent_self_review===false&&
 reviewers[0].reviewers?.length===1&&reviewers[0].reviewers[0].type==="User"&&
 reviewers[0].reviewers[0].reviewer?.id===325264809&&
 env.deployment_branch_policy?.custom_branch_policies===true&&env.deployment_branch_policy?.protected_branches===false,"REVIEWER_POLICY_REJECTED");
 need(policies?.total_count===1&&policies.branch_policies?.length===1&&policies.branch_policies[0].name==="main"&&policies.branch_policies[0].type==="branch","BRANCH_POLICY_REJECTED");
}
export function verifyAuthorization(raw,currentRaw,expected,now=Date.now()){
 need(typeof raw==="string"&&raw.length<=4096&&raw===currentRaw,"AUTHORIZATION_CHANGED_OR_MISSING");
 let a;try{a=JSON.parse(raw)}catch{throw Error("AUTHORIZATION_JSON_REJECTED")}
 need(a&&typeof a==="object"&&!Array.isArray(a)&&JSON.stringify(Object.keys(a).sort())===JSON.stringify(fields),"AUTHORIZATION_FIELDS_REJECTED");
 // Require canonical JSON to reject duplicate keys and ambiguous serializations.
 need(raw===JSON.stringify(Object.fromEntries(fields.map(k=>[k,a[k]]))),"AUTHORIZATION_CANONICAL_REJECTED");
 need(a.version===1&&a.environment===ENV&&a.repository===REPO&&a.revoked===false&&
 a.project===PROJECT&&a.neonProject===PROFILE.project&&a.neonBranch===PROFILE.branch&&
 a.neonEndpoint===PROFILE.endpoint&&a.alias===ALIAS,"AUTHORIZATION_SCOPE_REJECTED");
 for(const k of ["main","candidate","merge"])need(sha(a[k])&&a[k]===expected[k],"AUTHORIZATION_SHA_REJECTED");
 for(const k of ["pr","runId","attempt"])need(id(a[k])&&a[k]===expected[k],"AUTHORIZATION_RUN_REJECTED");
 need(/^dpl_[A-Za-z0-9]+$/.test(a.deployment??"")&&a.deployment===expected.deployment,"AUTHORIZATION_DEPLOYMENT_REJECTED");
 const issued=date(a.issuedAt),until=date(a.expiresAt);
 need(Number.isFinite(now)&&Number.isFinite(issued)&&Number.isFinite(until)&&issued<=now&&
 until-issued<=60*60_000&&until-now>5*60_000,"AUTHORIZATION_TIME_REJECTED");
 return a;
}
export function verifyRun(run,expected){
 need(run?.id===expected.runId&&run.run_attempt===expected.attempt&&run.event==="workflow_dispatch"&&
 run.head_branch==="main"&&run.head_sha===expected.main&&run.path===WORKFLOW&&run.status==="in_progress"&&
 run.repository?.full_name===REPO&&run.head_repository?.full_name===REPO,"RUN_READBACK_REJECTED");
}
export function verifyAliasAndOrigin(d,lookup,aliases){
 need(lookup?.id===d.id&&lookup.projectId===PROJECT&&lookup.url===d.url&&lookup.readyState==="READY"&&
 (lookup.target===null||lookup.target==="preview")&&lookup.meta?.githubCommitRef==="preview"&&
 lookup.meta?.githubCommitSha===d.meta?.githubCommitSha,"ORIGIN_READBACK_REJECTED");
 need(Array.isArray(aliases?.aliases)&&aliases.aliases.some(x=>(typeof x==="string"?x:x?.alias)===ALIAS),"ALIAS_READBACK_REJECTED");
}
export function verifyReadback(d,expected,raw,now=Date.now()){
 verifyProtection(d.environment,d.policies);
 verifyRun(d.run,expected);
 verifyAuthorization(raw,d.authorization?.value,expected,now);
 const identity=validatePrepromotionIdentity(d,expected);
 verifyAliasAndOrigin(d.deployment,d.originLookup,d.aliases);
 verifyPermanentNeonReadback("preview",d.neonBranch,d.neonEndpoint);
 return Object.freeze({result:"PASS_PREPROMOTION_READBACK_ONLY",candidate:identity.candidate,merge:identity.merge,
 deployment:identity.deployment,operationalAdmission:"NOT_ATTESTED",mergeAuthorized:false});
}
async function get(url,token){
 need(typeof token==="string"&&token.length>0,"READ_TOKEN_MISSING");
 let res;try{res=await fetch(url,{headers:{Authorization:"Bearer "+token,Accept:"application/json"},redirect:"error",signal:AbortSignal.timeout(20000)})}catch{throw Error("READBACK_TRANSPORT_REJECTED")}
 need(res.ok,"READBACK_HTTP_REJECTED");
 try{return await res.json()}catch{throw Error("READBACK_JSON_REJECTED")}
}
async function readback(e,expected){
 const gh=p=>get("https://api.github.com/repos/"+REPO+p,e.GH_TOKEN);
 const vc=p=>get("https://api.vercel.com"+p+(p.includes("?")?"&":"?")+"teamId="+TEAM,e.VERCEL_READ_TOKEN);
 const neon=p=>get("https://console.neon.tech/api/v2/projects/"+PROFILE.project+p,e.AGENCY_P2_NEON_METADATA_TOKEN);
 const ep="/environments/"+ENV;
 const [main,preview,pr,candidateCommit,mergeCommit,environment,policies,run,authorization,deployment,aliases,nb,ne]=await Promise.all([
 gh("/git/ref/heads/main"),gh("/git/ref/heads/preview"),gh("/pulls/"+expected.pr),
 gh("/git/commits/"+expected.candidate),gh("/git/commits/"+expected.merge),
 gh(ep),gh(ep+"/deployment-branch-policies?per_page=100"),gh("/actions/runs/"+expected.runId),
 gh(ep+"/variables/"+KEY),vc("/v13/deployments/"+expected.deployment),
 vc("/v2/deployments/"+expected.deployment+"/aliases"),neon("/branches/"+PROFILE.branch),neon("/endpoints/"+PROFILE.endpoint)]);
 // Validate before interpolating the deployment hostname in the next request.
 validatePrepromotionIdentity({main,preview,pr,candidateCommit,mergeCommit,deployment},expected);
 const originLookup=await vc("/v13/deployments/"+deployment.url);
 return {main,preview,pr,candidateCommit,mergeCommit,environment,policies,run,authorization,deployment,aliases,
 originLookup,neonBranch:nb.branch,neonEndpoint:ne.endpoint};
}
export async function controller(e=process.env){
 const checkout=execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8",stdio:["ignore","pipe","ignore"]}).trim();
 const executor=verifyExecutor(e,checkout);
 const expected={...executor,candidate:e.CANDIDATE_SHA,merge:e.CANDIDATE_MERGE_SHA,pr:Number(e.CANDIDATE_PR),deployment:e.DEPLOYMENT_ID};
 const raw=e.PEOS_PREPROMOTION_AUTHORIZATION;
 verifyAuthorization(raw,raw,expected);
 const first=verifyReadback(await readback(e,expected),expected,raw);
 const second=verifyReadback(await readback(e,expected),expected,raw);
 need(JSON.stringify(first)===JSON.stringify(second),"READBACK_CHANGED");
 return second;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{console.log(JSON.stringify(await controller()))}catch{console.error("HOLD_PREPROMOTION_READBACK");process.exitCode=1}
}
