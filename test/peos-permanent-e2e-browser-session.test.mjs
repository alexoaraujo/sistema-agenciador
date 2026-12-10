import {test} from "node:test";
import assert from "node:assert/strict";
import {e2eScope as s,resources} from "../scripts/e2e/permanent-e2e-contract.mjs";
import {expectSessionStatus,exerciseSessionContexts} from "../scripts/e2e/permanent-e2e-browser-session.mjs";
const origin="https://"+s.alias;
function fixture(change={}){
 const contexts=[],calls=[];
 const browser={newContext:async options=>{
  assert.deepEqual(options,{serviceWorkers:"block",acceptDownloads:false,ignoreHTTPSErrors:false});
  if(change.reuse&&contexts.length)return contexts[0];
  const c={role:"anonymous",closed:false,request:{fetch:async(url,o)=>{
   assert.equal(o.maxRedirects,0);assert.equal(o.maxRetries,0);assert.equal(o.timeout,15000);assert.equal(o.failOnStatusCode,false);
   assert.ok(url.startsWith(origin+"/api/private/"));
   if(o.method==="POST")assert.deepEqual(o.data,{});
   calls.push([c.role,o.method,url]);
   const status=c.role==="anonymous"?401:c.role==="nonOwner"?403:200;
   return {url:()=>change.url??url,status:()=>change.status??status,dispose:async()=>{c.disposals++}};
  }},disposals:0,close:async()=>{c.closed=true;if(change.closeFailure)throw Error("synthetic-secret")}};
  contexts.push(c);return c;
 }};
 let n=0;
 const adapters={guard:async()=>{n++;return change.guardAt===n?{result:"HOLD"}:{result:"PASS_E2E_SESSION_GUARD_CONTRACT_ONLY",operationalAdmission:"NOT_ATTESTED"}},establish:async()=>{},login:async(c,role)=>{if(change.loginFailure===role)throw Error("synthetic-secret");c.role=role},logout:async c=>{if(!change.logoutFailure)c.role="anonymous"}};
 return {browser,adapters,contexts,calls};
}
const run=f=>exerciseSessionContexts(f.browser,origin,f.adapters);
test("três contextos separados, negativas GET/POST nas cinco APIs, logout e cleanup",async()=>{
 const f=fixture(),r=await run(f);
 assert.equal(r.result,"PASS_PERMANENT_BROWSER_SESSION_CONTRACT_ONLY");assert.equal(r.liveExecutionAuthorized,false);
 assert.deepEqual(r.anonymous,Object.fromEntries(resources.map(r=>[r,401])));
 assert.deepEqual(r.nonOwner,Object.fromEntries(resources.map(r=>[r,403])));
 assert.equal(r.owner,200);assert.equal(f.contexts.length,3);
 assert.ok(f.contexts.every(c=>c.closed));assert.equal(f.contexts.reduce((a,c)=>a+c.disposals,0),f.calls.length);
 assert.equal(f.calls.filter(c=>c[1]==="POST").length,10);
 assert.ok(!f.calls.some(c=>c[0]==="owner"&&c[1]!=="GET"));
});
for(const [name,change] of [["redirecionamento",{status:302}],["URL divergente",{url:"https://example.invalid"}],["401 indevido",{status:401}],["guard revogado",{guardAt:3}],["login falhou",{loginFailure:"owner"}],["logout falhou",{logoutFailure:true}],["contexto reutilizado",{reuse:true}],["cleanup falhou",{closeFailure:true}]])test("rejeita "+name,async()=>{
 const f=fixture(change);await assert.rejects(run(f),{message:"HOLD_PERMANENT_BROWSER_SESSION"});assert.ok(f.contexts.every(c=>c.closed));
});
test("origem e caminhos fora do escopo não fazem rede",async()=>{
 const c={request:{fetch:()=>assert.fail("rede indevida")}};
 for(const [o,path,method,status] of [["https://example.invalid","/api/private/authorization","GET",200],[origin,"/api/private/operations/../authorization","GET",200],[origin,"/api/private/operations/companies","POST",200],[origin,"/api/private/authorization","POST",401],[origin,"/api/private/operations/companies?x=1","GET",200]])await assert.rejects(expectSessionStatus(c,o,path,method,status),/HOLD_PERMANENT_BROWSER_STATUS/);
});
