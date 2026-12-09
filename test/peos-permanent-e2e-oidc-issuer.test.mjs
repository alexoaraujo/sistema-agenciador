import {test} from "node:test";
import assert from "node:assert/strict";
import {e2eScope as s} from "../scripts/e2e/permanent-e2e-contract.mjs";
import {createPreparedOidcIssuer} from "../scripts/e2e/permanent-e2e-oidc-issuer.mjs";
const now=Date.parse("2026-12-09T18:20:00Z"),seconds=now/1000;
const x={controller:"a".repeat(40),candidate:"b".repeat(40),deployment:"dpl_e2e",probeDeployment:"dpl_probe",probeRunId:10,probeAttempt:1,probeReceiptSha256:"c".repeat(64),runId:12,attempt:1,auth0ClientIdSha256:"d".repeat(64)};
const shared=Object.fromEntries(["repository","project","alias","neonProject","neonBranch","neonEndpoint","database"].map(k=>[k,s[k]]));
const auth={version:1,purpose:"permanent-preview-auth0-e2e",environment:s.environment,...shared,...x,issuedAt:"2026-12-09T18:00:00Z",expiresAt:"2026-12-09T19:00:00Z",revoked:false};
const canonical=o=>JSON.stringify(Object.fromEntries(Object.keys(o).sort().map(k=>[k,o[k]])));
const base={GITHUB_REPOSITORY:s.repository,GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/main",GITHUB_WORKFLOW_REF:s.repository+"/"+s.workflow+"@refs/heads/main",GITHUB_SHA:x.controller,GITHUB_WORKFLOW_SHA:x.controller,GITHUB_RUN_ID:"12",GITHUB_RUN_ATTEMPT:"1",PEOS_PERMANENT_E2E_AUTHORIZATION:canonical(auth),ACTIONS_ID_TOKEN_REQUEST_URL:"https://pipelines.actions.githubusercontent.com/test/_apis/distributedtask/hubs/oidctoken?api-version=7.1",ACTIONS_ID_TOKEN_REQUEST_TOKEN:"synthetic-request-token"};
const vercel="https://github.com/alexoaraujo",custody="urn:peos:custody-head:"+"f".repeat(64);
function fixture(patch={}){
 const e={...base},calls=[];let guards=0;
 const options={clock:()=>now,guard:async()=>{guards++},fetcher:async(url,o)=>{
  const u=new URL(url);assert.equal(u.hostname,"pipelines.actions.githubusercontent.com");assert.equal(u.searchParams.get("api-version"),"7.1");
  assert.equal(o.headers.Authorization,"Bearer synthetic-request-token");assert.equal(o.redirect,"error");assert.equal(o.credentials,"omit");assert.equal(o.cache,"no-store");
  const aud=u.searchParams.get("audience");calls.push(aud);
  const claims={iss:"https://token.actions.githubusercontent.com",aud,repository:s.repository,environment:s.environment,event_name:"workflow_dispatch",ref:"refs/heads/main",sha:x.controller,workflow_ref:e.GITHUB_WORKFLOW_REF,workflow_sha:x.controller,run_id:"12",run_attempt:"1",runner_environment:"github-hosted",iat:seconds,exp:seconds+300,...patch};
  const value=["eyJhbGciOiJSUzI1NiJ9",Buffer.from(JSON.stringify(claims)).toString("base64url"),"synthetic"].join(".");
  return new Response(JSON.stringify({value}),{headers:{"content-type":"application/json"}});
 }};
 return {e,options,calls,guards:()=>guards,create:()=>createPreparedOidcIssuer(e,x.controller,x,options)};
}
test("emite somente audiences Vercel e custódia vinculadas ao contexto aprovado",async()=>{
 const f=fixture(),issue=f.create();
 for(const a of [vercel,custody,custody]){const t=await issue(a);assert.equal(JSON.parse(Buffer.from(t.split(".")[1],"base64url")).aud,a)}
 assert.deepEqual(f.calls,[vercel,custody,custody]);assert.equal(f.guards(),3);
 await assert.rejects(issue("https://other.invalid"),/HOLD_PREPARED_OIDC_ISSUANCE/);assert.equal(f.calls.length,3);
});
test("endpoint fora do escopo não recebe credencial",()=>{
 for(const url of ["http://pipelines.actions.githubusercontent.com/oidctoken","https://pipelines.actions.githubusercontent.com.evil.invalid/oidctoken","https://evil.invalid/oidctoken","https://pipelines.actions.githubusercontent.com/other","https://pipelines.actions.githubusercontent.com/oidctoken?audience=other","https://user@pipelines.actions.githubusercontent.com/oidctoken"]){
  const f=fixture();f.e.ACTIONS_ID_TOKEN_REQUEST_URL=url;
  assert.throws(f.create,/HOLD_PREPARED_OIDC_CONFIG/);assert.equal(f.calls.length,0);
 }
});
test("revogação durante guard ou troca de token impede emissão",async()=>{
 for(const change of [e=>e.PEOS_PERMANENT_E2E_AUTHORIZATION=canonical({...auth,revoked:true}),e=>e.ACTIONS_ID_TOKEN_REQUEST_TOKEN="other"]){
  const f=fixture();f.options.guard=async()=>change(f.e);
  await assert.rejects(f.create()(vercel),/HOLD_PREPARED_OIDC_ISSUANCE/);assert.equal(f.calls.length,0);
 }
});
test("claims divergentes, expirados e resposta redirecionada falham sem retry",async()=>{
 for(const patch of [{aud:"wrong"},{sha:"e".repeat(40)},{run_attempt:"2"},{environment:"other"},{exp:seconds+30}]){
  const f=fixture(patch);await assert.rejects(f.create()(vercel),/HOLD_PREPARED_OIDC_ISSUANCE/);assert.equal(f.calls.length,1);
 }
 const f=fixture();let n=0;f.options.fetcher=async()=>{n++;return new Response(null,{status:302,headers:{location:"https://evil.invalid"}})};
 await assert.rejects(f.create()(custody),/HOLD_PREPARED_OIDC_ISSUANCE/);assert.equal(n,1);
});
