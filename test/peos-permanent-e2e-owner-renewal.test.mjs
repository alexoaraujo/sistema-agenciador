import {test} from "node:test";
import assert from "node:assert/strict";
import {e2eScope as s} from "../scripts/e2e/permanent-e2e-contract.mjs";
import {createRenewableOwnerSession} from "../scripts/e2e/permanent-e2e-owner-renewal.mjs";
const url="https://"+s.alias+"/api/private/authorization";
function fixture(statuses){
 const calls=[],contexts=[];
 const browser={newContext:async options=>{
  assert.deepEqual(options,{serviceWorkers:"block",acceptDownloads:false,ignoreHTTPSErrors:false});
  const c={closed:false,request:{fetch:async(u,o)=>{
   assert.equal(u,url);assert.equal(o.method,"GET");assert.equal(o.maxRedirects,0);assert.equal(o.maxRetries,0);assert.equal(o.headers["x-vercel-trusted-oidc-idp-token"],"synthetic-token");assert.equal(c.closed,false);
   calls.push("probe");const status=statuses.shift();return {url:()=>url,status:()=>status,dispose:async()=>calls.push("dispose")};
  }},close:async()=>{c.closed=true;calls.push("close")}};
  contexts.push(c);return c;
 }};
 const options={guard:async()=>calls.push("guard"),establish:async()=>calls.push("establish"),login:async()=>calls.push("login"),getToken:async()=>"synthetic-token"};
 return {browser,options,calls,contexts};
}
test("renova contexto apenas após 401 e antes de nova mutação",async()=>{
 const f=fixture([200,200,401,200]),r=createRenewableOwnerSession(f.browser,f.options);
 const a=await r.ensure();assert.equal(await r.ensure(),a);
 const b=await r.ensure();assert.notEqual(a,b);assert.equal(a.closed,true);assert.equal(b.closed,false);
 assert.equal(f.calls.filter(v=>v==="login").length,2);assert.equal(f.calls.filter(v=>v==="probe").length,4);
 await r.close();assert.equal(b.closed,true);
 await assert.rejects(r.ensure(),/HOLD_OWNER_SESSION_RENEWAL/);
});
for(const status of [403,503])test("não renova nem repete quando status "+status,async()=>{
 const f=fixture([200,status]),r=createRenewableOwnerSession(f.browser,f.options);await r.ensure();
 await assert.rejects(r.ensure(),/HOLD_OWNER_SESSION_RENEWAL/);
 assert.equal(f.contexts.length,1);assert.equal(f.contexts[0].closed,true);
 await assert.rejects(r.ensure(),/HOLD_OWNER_SESSION_RENEWAL/);await r.close();
});
test("rejeita renovação concorrente sem fechar contexto da operação ativa",async()=>{
 const f=fixture([200]);let release,started;
 const gate=new Promise(r=>release=r),entered=new Promise(r=>started=r);
 f.options.login=async()=>{started();await gate};
 const r=createRenewableOwnerSession(f.browser,f.options),pending=r.ensure();
 await entered;await assert.rejects(r.ensure(),/HOLD_OWNER_SESSION_RENEWAL/);
 assert.equal(f.contexts[0].closed,false);release();assert.equal(await pending,f.contexts[0]);await r.close();
});
test("falha de novo login mantém HOLD sem retry",async()=>{
 const f=fixture([200,401,401]),r=createRenewableOwnerSession(f.browser,f.options);await r.ensure();
 await assert.rejects(r.ensure(),/HOLD_OWNER_SESSION_RENEWAL/);
 assert.equal(f.contexts.length,2);assert.ok(f.contexts.every(c=>c.closed));await r.close();
});
