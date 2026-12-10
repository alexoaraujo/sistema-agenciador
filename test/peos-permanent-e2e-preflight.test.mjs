import {test} from "node:test";
import assert from "node:assert/strict";
import {createHmac} from "node:crypto";
import {e2eScope as s,expectedE2EBindings} from "../scripts/e2e/permanent-e2e-contract.mjs";
import {verifyE2EIdentity,readE2EPrerequisites,createE2EConfigurationGuard} from "../scripts/e2e/permanent-e2e-preflight.mjs";
import {permanentNeonProfile} from "../scripts/e2e/permanent-neon-contract.mjs";
const p=permanentNeonProfile("preview"),now=Date.parse("2026-12-09T18:20:00Z");
const x={controller:"a".repeat(40),candidate:"b".repeat(40),deployment:"dpl_e2e",probeDeployment:"dpl_probe",probeRunId:10,probeAttempt:1,probeReceiptSha256:"c".repeat(64),runId:12,attempt:1,auth0ClientIdSha256:"d".repeat(64)};
const shared=Object.fromEntries(["repository","project","alias","neonProject","neonBranch","neonEndpoint","database"].map(k=>[k,s[k]]));
const a={version:1,purpose:"permanent-preview-auth0-e2e",environment:s.environment,...shared,...x,issuedAt:"2026-12-09T18:00:00Z",expiresAt:"2026-12-09T19:00:00Z",revoked:false};
const raw=JSON.stringify(Object.fromEntries(Object.keys(a).sort().map(k=>[k,a[k]])));
const env={GITHUB_REPOSITORY:s.repository,GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/main",GITHUB_WORKFLOW_REF:s.repository+"/"+s.workflow+"@refs/heads/main",GITHUB_SHA:x.controller,GITHUB_WORKFLOW_SHA:x.controller,GITHUB_RUN_ID:"12",GITHUB_RUN_ATTEMPT:"1",PEOS_PERMANENT_E2E_AUTHORIZATION:raw,PEOS_GITHUB_READ_TOKEN:"synthetic-gh",VERCEL_READ_TOKEN:"synthetic-vc",AGENCY_P2_NEON_METADATA_TOKEN:"synthetic-neon"};
function fixture(){
 const d={id:x.deployment,projectId:s.project,readyState:"READY",target:null,url:"synthetic.vercel.app",meta:{githubCommitSha:x.candidate,githubCommitRef:"preview",githubOrg:"alexoaraujo",githubRepo:"sistema-agenciador"}};
 return {environment:{name:s.environment,can_admins_bypass:false,deployment_branch_policy:{custom_branch_policies:true,protected_branches:false},protection_rules:[{type:"required_reviewers",prevent_self_review:false,reviewers:[{type:"User",reviewer:{id:325264809}}]}]},policies:{total_count:1,branch_policies:[{name:"main",type:"branch"}]},main:{ref:"refs/heads/main",object:{sha:x.controller}},preview:{ref:"refs/heads/preview",object:{sha:x.candidate}},run:{id:x.runId,run_attempt:1,event:"workflow_dispatch",status:"in_progress",head_branch:"main",head_sha:x.controller,path:s.workflow,repository:{full_name:s.repository},head_repository:{full_name:s.repository}},deployment:d,aliasLookup:structuredClone(d),originLookup:structuredClone(d),aliases:{aliases:[s.alias]},neonBranch:{id:p.branch,project_id:p.project,parent_id:p.parent,name:"preview",default:false,current_state:"ready",expires_at:null},neonEndpoint:{id:p.endpoint,project_id:p.project,branch_id:p.branch,host:p.host,type:"read_write",disabled:false}};
}
test("identidade READY não prova bindings imutáveis",()=>{const d=fixture();d.deployment.buildBindings={arbitrary:"untrusted"};assert.deepEqual(verifyE2EIdentity(d,x),{origin:"synthetic.vercel.app"})});
for(const [name,mutate] of [["environment Probe",d=>d.environment.name="AGENCY-P2-Permanent-Preview-Probe"],["bypass",d=>d.environment.can_admins_bypass=true],["branch wildcard",d=>d.policies.branch_policies[0].name="*"],["main mudou",d=>d.main.object.sha="c".repeat(40)],["preview mudou",d=>d.preview.object.sha="c".repeat(40)],["run divergente",d=>d.run.run_attempt=2],["fork",d=>d.run.head_repository.full_name="other/repo"],["deployment Probe",d=>d.deployment.id=x.probeDeployment],["production",d=>d.deployment.target="production"],["alias mudou",d=>d.aliasLookup.id="dpl_other"],["origin mudou",d=>d.originLookup.url="other.vercel.app"],["alias ausente",d=>d.aliases.aliases=[]],["Neon descartável",d=>d.neonBranch.expires_at="2026-12-10T00:00:00Z"],["endpoint errado",d=>d.neonEndpoint.id="ep-other"]])test("rejeita "+name,()=>{const d=fixture();mutate(d);assert.throws(()=>verifyE2EIdentity(d,x))});
test("sem autorização válida não consulta provedores",async()=>{let calls=0;for(const delta of [{PEOS_PERMANENT_E2E_AUTHORIZATION:""},{GITHUB_REF:"refs/heads/preview"},{VERCEL_READ_TOKEN:""}])await assert.rejects(readE2EPrerequisites({...env,...delta},x.controller,x,{clock:()=>now,fetcher:async()=>{calls++;throw Error("secret")}}),/HOLD_PERMANENT_E2E_PREFLIGHT/);assert.equal(calls,0)});
test("falha de transporte não propaga tokens ou corpo",async()=>{await assert.rejects(readE2EPrerequisites(env,x.controller,x,{clock:()=>now,fetcher:async()=>{throw Error("synthetic-secret")}}),{message:"HOLD_PERMANENT_E2E_PREFLIGHT"})});

const canonical=o=>JSON.stringify(Object.fromEntries(Object.keys(o).sort().map(k=>[k,o[k]])));
function guardFixture(){
 const e={...env,PEOS_RUNTIME_ATTESTATION_KEY:"f".repeat(64)};
 const d=fixture(),calls=[],nonces=[];
 const g="/repos/"+s.repository,h=g+"/environments/"+s.environment;
 const fetcher=async(url,o)=>{
  const u=new URL(url);calls.push(u.hostname+u.pathname);
  assert.equal(o.redirect,"error");
  let value;
  if(u.hostname==="api.github.com"){
   assert.equal(o.headers.Authorization,"Bearer synthetic-gh");
   const table={[g+"/git/ref/heads/main"]:d.main,[g+"/git/ref/heads/preview"]:d.preview,[h]:d.environment,[h+"/deployment-branch-policies"]:d.policies,[g+"/actions/runs/"+x.runId]:d.run,[h+"/variables/PEOS_PERMANENT_E2E_AUTHORIZATION"]:{name:"PEOS_PERMANENT_E2E_AUTHORIZATION",value:e.PEOS_PERMANENT_E2E_AUTHORIZATION}};
   value=table[u.pathname];
  }else if(u.hostname==="api.vercel.com"){
   assert.equal(o.headers.Authorization,"Bearer synthetic-vc");
   value=({["/v13/deployments/"+x.deployment]:d.deployment,["/v2/deployments/"+x.deployment+"/aliases"]:d.aliases,["/v13/deployments/"+s.alias]:d.aliasLookup,["/v13/deployments/"+d.deployment.url]:d.originLookup})[u.pathname];
  }else if(u.hostname==="console.neon.tech"){
   assert.equal(o.headers.Authorization,"Bearer synthetic-neon");
   value=u.pathname.includes("/branches/")?{branch:d.neonBranch}:{endpoint:d.neonEndpoint};
  }else{
   assert.equal(u.hostname,d.deployment.url);assert.equal(u.pathname,"/api/peos/runtime-attestation");assert.equal(o.method,"POST");assert.equal(o.headers.Authorization,undefined);
   const nonce=o.headers["x-peos-nonce"],at=o.headers["x-peos-at"];
   assert.ok(!nonces.includes(nonce));nonces.push(nonce);
   const payload={version:1,project:s.project,deployment:x.deployment,candidate:x.candidate,origin:d.deployment.url,nonce,at,observedAt:at,buildBindings:expectedE2EBindings(x,a),auth0ClientIdSha256:x.auth0ClientIdSha256,runtimeBinding:"VALID_FORMAT_AND_POLICY_ONLY",operationalAdmission:"NOT_ATTESTED"};
   value={payload,signature:createHmac("sha256",Buffer.from(e.PEOS_RUNTIME_ATTESTATION_KEY,"hex")).update("PEOS_RUNTIME_V1/response\n"+canonical({...payload,buildBindings:canonical(payload.buildBindings)})).digest("hex")};
  }
  assert.ok(value);
  return new Response(JSON.stringify(value),{headers:{"content-type":"application/json","cache-control":"no-store"}});
 };
 return {e,d,calls,nonces,fetcher};
}
test("guard consulta provedores e atesta runtime com nonce novo em cada operação",async()=>{
 const f=guardFixture(),guard=createE2EConfigurationGuard(f.e,x.controller,x,{fetcher:f.fetcher,clock:()=>now});
 for(let i=0;i<2;i++)assert.deepEqual(await guard(),{result:"PASS_E2E_CONFIGURATION_GUARD_ONLY",operationalAdmission:"NOT_ATTESTED",liveExecutionAuthorized:false});
 assert.equal(f.nonces.length,2);assert.equal(f.calls.filter(v=>v.includes("/git/ref/heads/main")).length,4);
 f.d.aliasLookup.id="dpl_other";
 await assert.rejects(guard(),/HOLD_E2E_CONFIGURATION_GUARD/);
 const count=f.calls.length;f.d.aliasLookup.id=x.deployment;
 await assert.rejects(guard(),/HOLD_E2E_CONFIGURATION_GUARD/);assert.equal(f.calls.length,count);
});
test("guard rejeita revogação, credencial alterada e fim de reserva antes da rede",async()=>{
 for(const change of ["authorization","token","time"]){
  const f=guardFixture();let current=now;
  const guard=createE2EConfigurationGuard(f.e,x.controller,x,{fetcher:f.fetcher,clock:()=>current});
  if(change==="authorization")f.e.PEOS_PERMANENT_E2E_AUTHORIZATION=canonical({...a,revoked:true});
  if(change==="token")f.e.VERCEL_READ_TOKEN="other";
  if(change==="time")current=Date.parse(a.expiresAt)-600000;
  await assert.rejects(guard(),/HOLD_E2E_CONFIGURATION_GUARD/);assert.equal(f.calls.length,0);
 }
});
test("guard rejeita resposta HMAC adulterada e bloqueia execução subsequente",async()=>{
 const f=guardFixture(),fetcher=async(u,o)=>{
  const r=await f.fetcher(u,o);if(!u.endsWith("/api/peos/runtime-attestation"))return r;
  const body=await r.json();body.signature="0".repeat(64);
  return new Response(JSON.stringify(body),{headers:{"content-type":"application/json","cache-control":"no-store"}});
 };
 const guard=createE2EConfigurationGuard(f.e,x.controller,x,{fetcher,clock:()=>now});
 await assert.rejects(guard(),/HOLD_E2E_CONFIGURATION_GUARD/);
 const count=f.calls.length;await assert.rejects(guard(),/HOLD_E2E_CONFIGURATION_GUARD/);assert.equal(f.calls.length,count);
});

test("aceita expires_at omitido pelo Neon para branch permanente",()=>{const d=fixture();delete d.neonBranch.expires_at;assert.deepEqual(verifyE2EIdentity(d,x),{origin:"synthetic.vercel.app"})});
