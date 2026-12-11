import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash,generateKeyPairSync} from "node:crypto";
import {createCustodyPublisherAuthorization} from "../scripts/e2e/permanent-e2e-custody-publisher-authorization.mjs";
import {e2eScope as s} from "../scripts/e2e/permanent-e2e-contract.mjs";
const now=Date.parse("2026-12-09T18:20:00Z"),hash=b=>createHash("sha256").update(b).digest("hex");
const canonical=v=>JSON.stringify(v,(_,o)=>o&&typeof o==="object"&&!Array.isArray(o)?Object.fromEntries(Object.keys(o).sort().map(k=>[k,o[k]])):o);
const binding={controller:"a".repeat(40),candidate:"b".repeat(40),deployment:"dpl_e2e",runId:12,attempt:1};
const times={issuedAt:"2026-12-09T18:00:00Z",expiresAt:"2026-12-09T19:00:00Z",revoked:false};
const {publicKey}=generateKeyPairSync("ed25519"),origin="https://custody.example.invalid",env="/environments/"+s.environment;
const ek="PEOS_PERMANENT_E2E_AUTHORIZATION",ck="PEOS_PERMANENT_E2E_CUSTODY_AUTHORIZATION";
function fixture(){
 const e=canonical({version:1,purpose:"permanent-preview-auth0-e2e",environment:s.environment,...Object.fromEntries(["repository","project","alias","neonProject","neonBranch","neonEndpoint","database"].map(k=>[k,s[k]])),...binding,probeDeployment:"dpl_probe",probeRunId:10,probeAttempt:1,probeReceiptSha256:"c".repeat(64),auth0ClientIdSha256:"d".repeat(64),...times});
 const c=canonical({version:1,purpose:"permanent-preview-journal-custody",repository:s.repository,environment:s.environment,...binding,...times,origin,publicKeySha256:hash(publicKey.export({format:"der",type:"spki"})),recipientSha256:"1".repeat(64),writerKeyIdSha256:"2".repeat(64),readerKeyIdSha256:"3".repeat(64),toolchainManifestSha256:"4".repeat(64),awsImageId:"sha256:"+"5".repeat(64)});
 const repository={id:123,full_name:s.repository,owner:{id:456}};
 const data=new Map([["/git/ref/heads/main",{ref:"refs/heads/main",object:{sha:binding.controller}}],["/git/ref/heads/preview",{ref:"refs/heads/preview",object:{sha:binding.candidate}}],[env,{name:s.environment,can_admins_bypass:false,protection_rules:[{type:"required_reviewers",prevent_self_review:false,reviewers:[{type:"User",reviewer:{id:325264809}}]}],deployment_branch_policy:{custom_branch_policies:true,protected_branches:false}}],[env+"/deployment-branch-policies?per_page=100",{total_count:1,branch_policies:[{name:"main",type:"branch"}]}],["/actions/runs/12",{id:12,run_attempt:1,event:"workflow_dispatch",status:"in_progress",head_branch:"main",head_sha:binding.controller,path:s.workflow,repository,head_repository:repository}],[env+"/variables/"+ek,{name:ek,value:e}],[env+"/variables/"+ck,{name:ck,value:c}]]);
 const q={version:1,purpose:"permanent-e2e-custody-head",binding,operation:"read",nonce:"6".repeat(64),issuedAt:now,previous:null,candidate:null};
 const principal={result:"PASS_CUSTODY_REQUEST_IDENTITY_ONLY",operationalAdmission:"NOT_ATTESTED",requestSha256:hash(canonical(q)),repositoryId:"123",ownerId:"456",runId:12,attempt:1,controller:binding.controller,expiresAt:now/1000+60};
 let calls=0;
 const opts={githubReadToken:"synthetic",repositoryId:"123",ownerId:"456",expectedE2E:e,expectedCustody:c,origin,publicKey,clock:()=>now,fetcher:async(url,o)=>{calls++;assert.equal(o.method,"GET");assert.equal(o.redirect,"error");assert.equal(o.headers.Authorization,"Bearer synthetic");const prefix="https://api.github.com/repos/"+s.repository;assert.ok(url.startsWith(prefix+"/"));const v=data.get(url.slice(prefix.length));return new Response(v?JSON.stringify(v):null,{status:v?200:404,headers:{"content-type":"application/json"}})}};
 return {opts,data,q,principal,calls:()=>calls};
}
test("independent publisher checks exact authorization, run, refs, environment and OIDC identity",async()=>{const f=fixture();const r=await createCustodyPublisherAuthorization(f.opts)(f.principal,f.q);assert.equal(r.result,"PASS_CUSTODY_PUBLISHER_AUTHORIZATION_CONTRACT_ONLY");assert.equal(r.operationalAdmission,"NOT_ATTESTED");assert.equal(f.calls(),7)});
for(const [name,mutate] of [
 ["revoked custody",f=>{f.data.get(env+"/variables/"+ck).value="{}"}],
 ["revoked E2E",f=>{f.data.get(env+"/variables/"+ek).value="{}"}],
 ["moved preview",f=>{f.data.get("/git/ref/heads/preview").object.sha="f".repeat(40)}],
 ["completed run",f=>{f.data.get("/actions/runs/12").status="completed"}],
 ["wrong attempt",f=>{f.data.get("/actions/runs/12").run_attempt=2}],
 ["bypass enabled",f=>{f.data.get(env).can_admins_bypass=true}],
 ["wrong reviewer",f=>{f.data.get(env).protection_rules[0].reviewers[0].reviewer.id=999}],
 ["self review enabled",f=>{f.data.get(env).protection_rules[0].prevent_self_review=true}],
 ["wrong branch policy",f=>{f.data.get(env+"/deployment-branch-policies?per_page=100").branch_policies[0].name="development"}],
 ["missing protected variable",f=>{f.data.delete(env+"/variables/"+ck)}],
 ["wrong principal digest",f=>{f.principal.requestSha256="0".repeat(64)}],
 ["expired principal",f=>{f.principal.expiresAt=now/1000}],
 ["wrong principal repository",f=>{f.principal.repositoryId="999"}]
])test("rejects "+name,async()=>{const f=fixture();mutate(f);await assert.rejects(createCustodyPublisherAuthorization(f.opts)(f.principal,f.q),/HOLD_CUSTODY_PUBLISHER_AUTHORIZATION/)});
test("rejects wrong public key at startup",()=>{const f=fixture();assert.throws(()=>createCustodyPublisherAuthorization({...f.opts,publicKey:generateKeyPairSync("ed25519").publicKey}),/HOLD_CUSTODY_PUBLISHER_AUTHORIZATION_CONFIG/)});
test("revalidates on every publisher guard call",async()=>{const f=fixture(),authorize=createCustodyPublisherAuthorization(f.opts);await authorize(f.principal,f.q);f.data.get(env+"/variables/"+ck).value="{}";await assert.rejects(authorize(f.principal,f.q));assert.equal(f.calls(),14)});
