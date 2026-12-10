import {test} from "node:test";
import assert from "node:assert/strict";
import {verifyNaturalSessionExpiry} from "../scripts/e2e/permanent-e2e-auth0-browser.mjs";
import {verifyFixtureAudit,exercisePermanentCrud,exerciseRenewablePermanentCrud} from "../scripts/e2e/permanent-e2e-crud.mjs";
import {createRenewableOwnerSession} from "../scripts/e2e/permanent-e2e-owner-renewal.mjs";
import {resources} from "../scripts/e2e/permanent-e2e-contract.mjs";
const now=Date.parse("2026-12-09T18:20:00Z"),owner="synthetic|owner";
const uuid=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const ids=Object.fromEntries(resources.map((r,i)=>[r,uuid(i+1)]));
function auditRows(ids){
 let i=100;
 return resources.flatMap(r=>{const name={companies:"company",drivers:"driver",vehicles:"vehicle",loads:"load",freights:"freight"}[r];return ["created","updated",...(["drivers","vehicles"].includes(r)?["documents_checked"]:[]),r==="freights"?"cancelled":"archived"].map(e=>({id:String(i++),entity_id:ids[r],event_type:name+"."+e,actor_subject:owner,occurred_at:new Date(now).toISOString()}))});
}
test("auditoria independente exige 17 eventos exatos e identidade",()=>{assert.equal(verifyFixtureAudit(auditRows(ids),ids,owner,now,now).operationalAdmission,"NOT_ATTESTED")});
for(const change of [r=>r.pop(),r=>r[0].actor_subject="other",r=>r[0].event_type="wrong",r=>r[1].id=r[0].id,r=>r[0].entity_id=uuid(999),r=>r[0].occurred_at="2020-01-01"])test("rejeita auditoria divergente "+String(change),()=>{const rows=auditRows(ids);change(rows);assert.throws(()=>verifyFixtureAudit(rows,ids,owner,now,now))});
test("expiração natural sem mutação de cookies ou chamadas durante espera",async()=>{
 let t=now;const seen=[];
 const r=await verifyNaturalSessionExpiry({}, {guard:async()=>{},clock:()=>t,sleep:async ms=>{assert.equal(ms,70000);assert.deepEqual(seen,[200]);t+=ms},statusCheck:async(c,o,p,m,s)=>{seen.push(s)}});
 assert.deepEqual(seen,[200,401,401]);assert.equal(r.status,401);
});
test("expiração simulada sem tempo decorrido rejeitada",async()=>{await assert.rejects(verifyNaturalSessionExpiry({}, {guard:async()=>{},clock:()=>now,sleep:async()=>{},statusCheck:async()=>{}}),/HOLD_NATURAL_SESSION_EXPIRY/)});
function fixture(fail=false){
 const records=new Map(),journal=[],calls=[];
 const ctx={request:{fetch:async(url,o)=>{
  const [,r,id,action]=new URL(url).pathname.match(/operations\/([^/]+)(?:\/([^/]+))?(?:\/([^/]+))?$/);
  assert.equal(o.maxRedirects,0);assert.equal(o.maxRetries,0);assert.equal(o.headers["x-vercel-trusted-oidc-idp-token"],"synthetic-token");
  if(o.method!=="GET")assert.equal(o.headers.Origin,new URL(url).origin);
  calls.push([r,o.method,id,action]);let status=200;let row;
  if(o.method==="POST"&&!id){status=201;row={id:ids[r],...o.data};records.set(r,row)}
  else {row=records.get(r);assert.equal(id,row.id);if(action)row.documents_checked_at=new Date(now).toISOString();else if(o.method==="PUT")Object.assign(row,o.data);else if(o.method==="DELETE")row.status=r==="freights"?"cancelled":"archived"}
  if(fail&&r==="loads"&&o.method==="PUT")status=503;
  return {url:()=>url,status:()=>status,body:async()=>Buffer.from(JSON.stringify({data:row})),dispose:async()=>{}};
 }}};
 const options={guard:async()=>{},getToken:async()=>"synthetic-token",journal:async v=>journal.push(v),auditRead:async()=>auditRows(ids),owner,runId:12,attempt:1,clock:()=>now};
 return {ctx,options,journal,calls};
}
test("CRUD das cinco APIs, journal e limpeza reversa",async()=>{const f=fixture();const r=await exercisePermanentCrud(f.ctx,f.options);assert.equal(r.fixtureCleanup,"PASS");assert.equal(r.liveExecutionAuthorized,false);assert.deepEqual(f.calls.filter(c=>c[1]==="DELETE").map(c=>c[0]),[...resources].reverse());assert.equal(f.journal.length,15)});
test("falha de atualização exige limpeza e não aprova",async()=>{const f=fixture(true);await assert.rejects(exercisePermanentCrud(f.ctx,f.options),/HOLD_PERMANENT_CRUD_OR_CLEANUP/);assert.deepEqual(f.calls.filter(c=>c[1]==="DELETE").map(c=>c[0]),["loads","vehicles","drivers","companies"])});

test("CRUD integrado renova sessão antes da próxima operação e mantém sequência sem retry",async()=>{
 const f=fixture(),contexts=[],used=[];let logins=0,probes=0;
 const browser={newContext:async()=>{
  const c={closed:false,request:{fetch:async(url,o)=>{
   assert.equal(c.closed,false);
   if(new URL(url).pathname==="/api/private/authorization"){
    assert.equal(o.method,"GET");probes++;
    return {url:()=>url,status:()=>probes===3?401:200,dispose:async()=>{}};
   }
   used.push(c);return f.ctx.request.fetch(url,o);
  }},close:async()=>{c.closed=true}};
  contexts.push(c);return c;
 }};
 const session=createRenewableOwnerSession(browser,{guard:f.options.guard,getToken:f.options.getToken,establish:async()=>{},login:async()=>{logins++}});
 try{
  const r=await exerciseRenewablePermanentCrud(session,f.options);
  assert.equal(r.fixtureCleanup,"PASS");assert.equal(r.liveExecutionAuthorized,false);
  assert.equal(logins,2);assert.equal(contexts.length,2);assert.equal(contexts[0].closed,true);
  assert.equal(used[0],contexts[0]);assert.equal(used[1],contexts[0]);assert.equal(used[2],contexts[1]);
  assert.equal(f.calls.filter(c=>c[1]==="POST"&&!c[2]).length,5);
  assert.equal(f.calls.filter(c=>c[1]==="PUT").length,5);
  assert.deepEqual(f.calls.filter(c=>c[1]==="DELETE").map(c=>c[0]),[...resources].reverse());
  assert.equal(f.journal.length,15);
 }finally{await session.close()}
 assert.ok(contexts.every(c=>c.closed));
});
test("401 após POST não permite renovar e repetir criação ambígua",async()=>{
 const f=fixture(),original=f.ctx.request.fetch;
 f.ctx.request.fetch=async(url,o)=>{const r=await original(url,o);return o.method==="POST"?{...r,status:()=>401}:r};
 let ensured=0;
 const session={ensure:async()=>{ensured++;return f.ctx},close:async()=>{}};
 await assert.rejects(exerciseRenewablePermanentCrud(session,f.options),/HOLD_PERMANENT_CRUD_OR_CLEANUP/);
 assert.equal(ensured,1);assert.equal(f.calls.length,1);assert.equal(f.calls[0][1],"POST");
 assert.deepEqual(f.journal.map(v=>v.phase),["CREATE_INTENT"]);
});
test("guard revogado durante aquisição do token bloqueia envio após intenção",async()=>{
 const f=fixture();let revoked=false;
 f.options.guard=async()=>{if(revoked)throw Error("synthetic revoked")};
 f.options.getToken=async()=>{revoked=true;return "synthetic-token"};
 await assert.rejects(exercisePermanentCrud(f.ctx,f.options),/HOLD_PERMANENT_CRUD_OR_CLEANUP/);
 assert.equal(f.calls.length,0);assert.deepEqual(f.journal.map(v=>v.phase),["CREATE_INTENT"]);
});

test("falha de custódia do ID impede cleanup de toda cadeia dependente",async()=>{
 const f=fixture(),record=f.options.journal;
 f.options.journal=async v=>{if(v.phase==="CREATED"&&v.resource==="vehicles")throw Error("synthetic custody loss");return record(v)};
 await assert.rejects(exercisePermanentCrud(f.ctx,f.options),/HOLD_PERMANENT_CRUD_OR_CLEANUP/);
 assert.deepEqual(f.calls.filter(c=>c[1]==="POST"&&!c[2]).map(c=>c[0]),["companies","drivers","vehicles"]);
 assert.equal(f.calls.filter(c=>c[1]==="DELETE").length,0);
 assert.equal(f.journal.at(-1).phase,"CREATE_INTENT");assert.equal(f.journal.at(-1).resource,"vehicles");
});
test("perda do checkpoint de archive impede exclusões ancestrais e retries",async()=>{
 const f=fixture(),record=f.options.journal;
 f.options.journal=async v=>{if(v.phase==="ARCHIVED_OR_CANCELLED"&&v.resource==="freights")throw Error("synthetic custody loss");return record(v)};
 await assert.rejects(exercisePermanentCrud(f.ctx,f.options),/HOLD_PERMANENT_CRUD_OR_CLEANUP/);
 assert.deepEqual(f.calls.filter(c=>c[1]==="DELETE").map(c=>c[0]),["freights"]);
 assert.equal(f.journal.length,10);
});
