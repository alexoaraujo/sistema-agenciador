// Independent publisher authorization. No listener, provisioning or write token.
import {createHash} from "node:crypto";
import {e2eScope as s,verifyE2EAuthorization} from "./permanent-e2e-contract.mjs";
import {validateCustodyHeadRequest} from "./permanent-e2e-custody-head-protocol.mjs";
const need=v=>{if(!v)throw Error("REJECTED")};
const canonical=v=>JSON.stringify(v,(_,o)=>o&&typeof o==="object"&&!Array.isArray(o)?Object.fromEntries(Object.keys(o).sort().map(k=>[k,o[k]])):o);
const hash=b=>createHash("sha256").update(b).digest("hex");
const bindingKeys=["controller","candidate","deployment","runId","attempt"];
const custodyKeys=["version","purpose","repository","environment",...bindingKeys,"origin","publicKeySha256","recipientSha256","writerKeyIdSha256","readerKeyIdSha256","toolchainManifestSha256","awsImageId","issuedAt","expiresAt","revoked"];
const digest=v=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
const id=v=>typeof v==="string"&&/^[1-9][0-9]{0,19}$/.test(v);
const e2eKey="PEOS_PERMANENT_E2E_AUTHORIZATION",custodyKey="PEOS_PERMANENT_E2E_CUSTODY_AUTHORIZATION";
const root="https://api.github.com/repos/"+s.repository,env="/environments/"+s.environment;
function verifyPublisherProtection(environment,policies){
 const rules=environment?.protection_rules;
 need(environment?.name===s.environment&&environment.can_admins_bypass===false&&Array.isArray(rules)&&rules.every(r=>["required_reviewers","branch_policy","wait_timer"].includes(r?.type))&&rules.filter(r=>r.type==="branch_policy").length<=1);
 const reviewers=rules.filter(r=>r.type==="required_reviewers"),timers=rules.filter(r=>r.type==="wait_timer");
 need(reviewers.length===1&&reviewers[0].prevent_self_review===false&&reviewers[0].reviewers?.length===1&&reviewers[0].reviewers[0].type==="User"&&reviewers[0].reviewers[0].reviewer?.id===325264809);
 need(timers.length<=1&&timers.every(t=>Number.isInteger(t.wait_timer)&&t.wait_timer>=0));
 need(environment.deployment_branch_policy?.custom_branch_policies===true&&environment.deployment_branch_policy?.protected_branches===false&&policies?.total_count===1&&policies.branch_policies?.length===1&&policies.branch_policies[0].name==="main"&&policies.branch_policies[0].type==="branch");
}
async function read(path,token,fetcher){
 const url=root+path;
 const r=await fetcher(url,{method:"GET",headers:{Authorization:"Bearer "+token,Accept:"application/json","Cache-Control":"no-cache"},redirect:"error",credentials:"omit",cache:"no-store",signal:AbortSignal.timeout(10000)});
 need(r.status===200&&!r.redirected&&(!r.url||r.url===url)&&/^application\/(?:json|[a-z0-9.+-]+\+json)(?:\s*;|$)/i.test(r.headers.get("content-type")??"")&&!r.headers.get("link")?.includes('rel="next"')&&r.body);
 const reader=r.body.getReader(),chunks=[];let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;need(size<=262144);chunks.push(value)}}finally{try{await reader.cancel()}catch{}reader.releaseLock()}
 const v=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(chunks)));need(v&&typeof v==="object"&&!Array.isArray(v));return v;
}
// Inputs are pinned by the independent service administrator, never supplied by HTTP clients.
// Readback checks the two exact protected authorizations, refs, workflow run and policy.
export function createCustodyPublisherAuthorization({githubReadToken,repositoryId,ownerId,expectedE2E,expectedCustody,origin,publicKey,fetcher=fetch,clock=Date.now}={}){
 try{
  need(typeof githubReadToken==="string"&&githubReadToken.length>0&&githubReadToken.length<=8192&&!/\s|[\u0000-\u001f\u007f]/.test(githubReadToken)&&id(repositoryId)&&id(ownerId)&&typeof fetcher==="function"&&typeof clock==="function");
  need(typeof expectedE2E==="string"&&expectedE2E.length<=4096&&typeof expectedCustody==="string"&&expectedCustody.length<=4096);
  const x=Object.freeze(JSON.parse(expectedE2E)),c=Object.freeze(JSON.parse(expectedCustody));
  const a=verifyE2EAuthorization(expectedE2E,expectedE2E,x,clock());
  need(canonical(c)===expectedCustody&&Object.keys(c).sort().join(",")===[...custodyKeys].sort().join(",")&&c.version===1&&c.purpose==="permanent-preview-journal-custody"&&c.repository===s.repository&&c.environment===s.environment&&c.revoked===false&&bindingKeys.every(k=>c[k]===x[k])&&c.issuedAt===a.issuedAt&&c.expiresAt===a.expiresAt);
  need(typeof origin==="string"&&/^https:\/\/[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$/.test(origin)&&origin.length<=253&&new URL(origin).origin===origin&&origin!=="https://"+s.alias&&origin===c.origin);
  need(publicKey?.type==="public"&&publicKey.asymmetricKeyType==="ed25519"&&hash(publicKey.export({format:"der",type:"spki"}))===c.publicKeySha256&&["publicKeySha256","recipientSha256","writerKeyIdSha256","readerKeyIdSha256","toolchainManifestSha256"].every(k=>digest(c[k]))&&c.writerKeyIdSha256!==c.readerKeyIdSha256&&/^sha256:[a-f0-9]{64}$/.test(c.awsImageId));
  return async(principal,request)=>{
   try{
    const q=structuredClone(request),requestSha256=hash(canonical(q));
    const check=()=>{
     const now=clock();validateCustodyHeadRequest(q,now);verifyE2EAuthorization(expectedE2E,expectedE2E,x,now);
     need(bindingKeys.every(k=>q.binding[k]===x[k])&&principal?.result==="PASS_CUSTODY_REQUEST_IDENTITY_ONLY"&&principal.operationalAdmission==="NOT_ATTESTED"&&principal.requestSha256===requestSha256&&principal.repositoryId===repositoryId&&principal.ownerId===ownerId&&principal.runId===x.runId&&principal.attempt===x.attempt&&principal.controller===x.controller&&Number.isSafeInteger(principal.expiresAt)&&principal.expiresAt>Math.floor(now/1000));
     if(q.operation==="cas")need(q.candidate.reference.writerIdSha256===c.writerKeyIdSha256);
    };
    check();
    const [main,preview,environment,policies,run,e2e,custody]=await Promise.all(["/git/ref/heads/main","/git/ref/heads/preview",env,env+"/deployment-branch-policies?per_page=100","/actions/runs/"+x.runId,env+"/variables/"+e2eKey,env+"/variables/"+custodyKey].map(path=>read(path,githubReadToken,fetcher)));
    need(environment.name===s.environment&&!policies.pagination?.next);
    verifyPublisherProtection(environment,policies);
    need(main.ref==="refs/heads/main"&&main.object?.sha===x.controller&&preview.ref==="refs/heads/preview"&&preview.object?.sha===x.candidate);
    need(run.id===x.runId&&run.run_attempt===x.attempt&&run.event==="workflow_dispatch"&&run.status==="in_progress"&&run.head_branch==="main"&&run.head_sha===x.controller&&run.path===s.workflow&&run.repository?.full_name===s.repository&&run.head_repository?.full_name===s.repository&&String(run.repository?.id)===repositoryId&&String(run.repository?.owner?.id)===ownerId&&String(run.head_repository?.id)===repositoryId);
    need(e2e.name===e2eKey&&custody.name===custodyKey&&custody.value===expectedCustody);
    verifyE2EAuthorization(expectedE2E,e2e.value,x,clock());check();
    return Object.freeze({result:"PASS_CUSTODY_PUBLISHER_AUTHORIZATION_CONTRACT_ONLY",operationalAdmission:"NOT_ATTESTED",requestSha256});
   }catch{throw Error("HOLD_CUSTODY_PUBLISHER_AUTHORIZATION")}
  };
 }catch{throw Error("HOLD_CUSTODY_PUBLISHER_AUTHORIZATION_CONFIG")}
}
