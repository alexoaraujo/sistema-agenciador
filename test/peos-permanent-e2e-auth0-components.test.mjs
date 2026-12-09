import {test} from "node:test";
import assert from "node:assert/strict";
import {verifyNaturalSessionExpiry} from "../scripts/e2e/permanent-e2e-auth0-browser.mjs";
import {verifyFixtureAudit,exercisePermanentCrud} from "../scripts/e2e/permanent-e2e-crud.mjs";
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
