import {test} from "node:test";
import assert from "node:assert/strict";
import {createHmac} from "node:crypto";
import {readRuntimeAttestation} from "../scripts/e2e/permanent-e2e-runtime-readback.mjs";
import {e2eScope as s,expectedE2EBindings} from "../scripts/e2e/permanent-e2e-contract.mjs";
const now=Date.parse("2026-12-09T18:20:00Z"),key="d".repeat(64),origin="synthetic.vercel.app";
const x={candidate:"a".repeat(40),deployment:"dpl_synthetic",auth0ClientIdSha256:"e".repeat(64)};
const a={issuedAt:"2026-12-09T18:00:00Z",expiresAt:"2026-12-09T19:00:00Z"};
const env={PEOS_RUNTIME_ATTESTATION_KEY:key,PEOS_GITHUB_READ_TOKEN:"synthetic-gh",VERCEL_READ_TOKEN:"synthetic-vc",AGENCY_P2_NEON_METADATA_TOKEN:"synthetic-neon"};
const canonical=o=>JSON.stringify(Object.fromEntries(Object.keys(o).sort().map(k=>[k,o[k]])));
const mac=(purpose,v)=>createHmac("sha256",Buffer.from(key,"hex")).update("PEOS_RUNTIME_V1/"+purpose+"\n"+v).digest("hex");
const seen=[];
function server(change={}){
 return async(url,o)=>{
  assert.equal(url,"https://"+origin+"/api/peos/runtime-attestation");
  assert.equal(o.method,"POST");assert.equal(o.redirect,"error");assert.equal(o.credentials,"omit");
  assert.equal(o.headers.Authorization,undefined);assert.equal(o.headers.Cookie,undefined);assert.ok(!JSON.stringify(o.headers).includes(key));assert.ok(!JSON.stringify(o.headers).includes("synthetic-gh"));
  const nonce=o.headers["x-peos-nonce"],at=o.headers["x-peos-at"],identity={project:s.project,deployment:x.deployment,candidate:x.candidate,origin};
  assert.match(nonce,/^[a-f0-9]{64}$/);assert.equal(o.headers["x-peos-proof"],mac("request",canonical({version:1,...identity,method:"POST",path:"/api/peos/runtime-attestation",nonce,at})));
  seen.push(nonce);
  const p={version:1,...identity,nonce,at,observedAt:at,buildBindings:expectedE2EBindings(x,a),auth0ClientIdSha256:x.auth0ClientIdSha256,runtimeBinding:"VALID_FORMAT_AND_POLICY_ONLY",operationalAdmission:"NOT_ATTESTED",...change.payload};
  const signature=change.signature??mac("response",canonical({...p,buildBindings:canonical(p.buildBindings)}));
  return new Response(change.body??JSON.stringify({payload:p,signature}),{status:change.status??200,headers:{"content-type":change.type??"application/json","cache-control":change.cache??"private, no-store, max-age=0"}});
 };
}
const run=(change={},e=env,o=origin,clock=()=>now)=>readRuntimeAttestation(e,x,o,a,{fetcher:server(change),clock});
test("desafios independentes e resposta restrita",async()=>{const r=await run();assert.deepEqual(r,{result:"PASS_RUNTIME_CONFIGURATION_ATTESTATION_ONLY",operationalAdmission:"NOT_ATTESTED"});await run();assert.notEqual(seen.at(-1),seen.at(-2))});
for(const [name,change] of [["nonce anterior",{payload:{nonce:"a".repeat(64)}}],["deployment errado",{payload:{deployment:"dpl_other"}}],["SHA errado",{payload:{candidate:"b".repeat(40)}}],["cliente errado",{payload:{auth0ClientIdSha256:"f".repeat(64)}}],["expiração divergente",{payload:{buildBindings:{...expectedE2EBindings(x,a),AGENCY_OPERATIONAL_LEASE_EXPIRES_AT:"2026-12-09T20:00:00Z"}}}],["API false",{payload:{buildBindings:{...expectedE2EBindings(x,a),AGENCY_OPERATIONAL_API_ENABLED:"false"}}}],["assinatura falsa",{signature:"0".repeat(64)}],["cache",{cache:"public, max-age=60"}],["redirect",{status:302}],["404",{status:404}],["tipo",{type:"text/html"}],["JSON excessivo",{body:"x".repeat(8193)}]])test("rejeita "+name,async()=>assert.rejects(run(change),/HOLD_E2E_RUNTIME_ATTESTATION/));
test("rejeita origem alias, chave ausente e reutilização AUTH0_SECRET antes da rede",async()=>{for(const [e,o] of [[env,s.alias],[{},origin],[{...env,AUTH0_SECRET:key},origin],[env,"evil.example"]])await assert.rejects(run({},e,o),/HOLD_E2E_RUNTIME_ATTESTATION/)});
test("rejeita resposta tardia",async()=>{let n=0;await assert.rejects(run({},env,origin,()=>n++?now+31000:now),/HOLD_E2E_RUNTIME_ATTESTATION/)});
