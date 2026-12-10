import {test} from "node:test";
import assert from "node:assert/strict";
import {e2eScope as s,resources,verifyBrowserReceipt} from "../scripts/e2e/permanent-e2e-contract.mjs";
import {exercisePermanentBrowserCore} from "../scripts/e2e/permanent-e2e-browser-core.mjs";
const now=Date.parse("2026-12-09T18:20:00Z"),owner="auth0|synthetic";
const x={controller:"a".repeat(40),candidate:"b".repeat(40),deployment:"dpl_e2e",probeDeployment:"dpl_probe",probeRunId:10,probeAttempt:1,probeReceiptSha256:"c".repeat(64),runId:12,attempt:1,auth0ClientIdSha256:"d".repeat(64)};
const shared=Object.fromEntries(["repository","project","alias","neonProject","neonBranch","neonEndpoint","database"].map(k=>[k,s[k]]));
const auth={version:1,purpose:"permanent-preview-auth0-e2e",environment:s.environment,...shared,...x,issuedAt:"2026-12-09T18:00:00Z",expiresAt:"2026-12-09T19:00:00Z",revoked:false};
const canonical=o=>JSON.stringify(Object.fromEntries(Object.keys(o).sort().map(k=>[k,o[k]])));
const env=()=>({GITHUB_REPOSITORY:s.repository,GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/main",GITHUB_WORKFLOW_REF:s.repository+"/"+s.workflow+"@refs/heads/main",GITHUB_SHA:x.controller,GITHUB_WORKFLOW_SHA:x.controller,GITHUB_RUN_ID:"12",GITHUB_RUN_ATTEMPT:"1",PEOS_PERMANENT_E2E_AUTHORIZATION:canonical(auth),AGENCY_OWNER_SUB:owner,AUTH0_OWNER_USERNAME:"owner@example.invalid",AUTH0_OWNER_PASSWORD:"synthetic"});
const ids=Object.fromEntries(resources.map((r,i)=>[r,"00000000-0000-4000-8000-"+String(i+1).padStart(12,"0")]));
function fixture(change={}){
 const contexts=[],calls=[],journal=[],records=new Map(),e=env();
 const browser={newContext:async options=>{
  assert.deepEqual(options,{serviceWorkers:"block",acceptDownloads:false,ignoreHTTPSErrors:false});
  const c={role:"anonymous",closed:false,close:async()=>{c.closed=true},request:{fetch:async(url,o)=>{
   assert.ok(!c.closed);assert.equal(o.maxRedirects,0);assert.equal(o.maxRetries,0);
   assert.equal(o.headers["x-vercel-trusted-oidc-idp-token"],"synthetic-token");
   if(o.method==="POST")assert.equal(o.headers.Origin,"https://"+s.alias);
   const path=new URL(url).pathname;calls.push([c.role,o.method,path]);let status=c.role==="anonymous"?401:c.role==="nonOwner"?403:200,row;
   if(change.deny&&c.role==="nonOwner")status=200;
   if(c.role==="owner"&&path.includes("/operations/")){
    const [,r,id,action]=path.match(/operations\/([^/]+)(?:\/([^/]+))?(?:\/([^/]+))?$/);
    if(o.method==="POST"&&!id){status=201;row={id:ids[r],...o.data};records.set(r,row)}
    else if(id){
     row=records.get(r);assert.equal(row.id,id);
     if(action)row.documents_checked_at=new Date(now).toISOString();
     else if(o.method==="PUT")Object.assign(row,o.data);
     else if(o.method==="DELETE")row.status=r==="freights"?"cancelled":"archived";
    }
   }
   return {url:()=>url,status:()=>status,body:async()=>Buffer.from(JSON.stringify({data:row})),dispose:async()=>{}};
  }}};
  contexts.push(c);return c;
 }};
 const adapters={
  login:async(c,creds)=>{c.role=creds.username==="owner@example.invalid"?"owner":"nonOwner";return {close:async()=>{}}},
  logout:async(p,c,{statusCheck})=>{c.role="anonymous";await statusCheck(c,"https://"+s.alias,"/api/private/authorization","GET",401);await p.close();return 401},
  temporary:async(_e,{operation})=>{const operationResult=await operation({username:"temp@example.invalid",password:"synthetic"});return {result:"PASS_TEMPORARY_USER_LIFECYCLE_COMPONENT_ONLY",operationalAdmission:"NOT_ATTESTED",temporaryUserCleanup:"PASS",operationResult}},
  expiry:async(c,{statusCheck})=>{await statusCheck(c,"https://"+s.alias,"/api/private/authorization","GET",200);c.role="anonymous";await statusCheck(c,"https://"+s.alias,"/api/private/authorization","GET",401);return {result:"PASS_NATURAL_SESSION_EXPIRY_COMPONENT_ONLY",status:401,operationalAdmission:"NOT_ATTESTED"}}
 };
 const auditRead=async actual=>{
  assert.deepEqual(actual,ids);let i=0;
  return resources.flatMap(r=>{const n={companies:"company",drivers:"driver",vehicles:"vehicle",loads:"load",freights:"freight"}[r];return ["created","updated",...(["drivers","vehicles"].includes(r)?["documents_checked"]:[]),r==="freights"?"cancelled":"archived"].map(event=>({id:String(++i),entity_id:ids[r],event_type:n+"."+event,actor_subject:owner,occurred_at:new Date(now).toISOString()}))});
 };
 const options={browser,guard:async()=>{},establish:async()=>{},getToken:async()=>"synthetic-token",journal:async v=>journal.push(v),auditRead,clock:()=>now,adapters};
 return {e,options,contexts,calls,journal};
}
test("núcleo integrado: negativas, cinco CRUDs, auditoria, logout e expiração em contextos isolados",async()=>{
 const f=fixture(),r=await exercisePermanentBrowserCore(f.e,x.controller,x,f.options);
 assert.equal(r.result,"PASS_PERMANENT_BROWSER_CORE_COMPONENT_ONLY");assert.equal(r.liveExecutionAuthorized,false);
 assert.equal(r.evidence.audit,"PASS");assert.equal(r.evidence.fixtureCleanup,"PASS");
 assert.equal(f.contexts.length,4);assert.ok(f.contexts.every(c=>c.closed));
 assert.equal(f.calls.filter(c=>c[0]==="owner"&&c[1]==="DELETE").length,5);
 assert.equal(f.journal.length,15);
 assert.throws(()=>verifyBrowserReceipt(r.evidence)); // sem prova de expiração operacional e deployment final
});
test("negativa indevida mantém HOLD e impede CRUD",async()=>{
 const f=fixture({deny:true});await assert.rejects(exercisePermanentBrowserCore(f.e,x.controller,x,f.options),/HOLD_PERMANENT_BROWSER_CORE/);
 assert.ok(f.contexts.every(c=>c.closed));assert.equal(f.journal.length,0);
});
test("autorização revogada antes de abrir contexto mantém HOLD",async()=>{
 const f=fixture();f.options.guard=async()=>{f.e.PEOS_PERMANENT_E2E_AUTHORIZATION=canonical({...auth,revoked:true})};
 await assert.rejects(exercisePermanentBrowserCore(f.e,x.controller,x,f.options),/HOLD_PERMANENT_BROWSER_CORE/);
 assert.equal(f.contexts.length,0);
});
