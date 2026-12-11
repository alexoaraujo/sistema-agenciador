// Servidor real da candidata #89, preservado por blob Git; transporte simulado.
// Não executar Next.js, Auth0, Neon ou Vercel nesta suíte.
import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {mkdtemp,readFile,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {pathToFileURL} from "node:url";
import {readRuntimeAttestation} from "../scripts/e2e/permanent-e2e-runtime-readback.mjs";
import {attestRuntime as installedAttestation} from "../lib/permanent-runtime-attestation.mjs";
import {e2eScope as s,expectedE2EBindings} from "../scripts/e2e/permanent-e2e-contract.mjs";
const source="b1ecaada1390c119a20f245264566c021c6ff80c",now=Date.parse("2026-12-09T18:20:00Z"),key="d".repeat(64),origin="synthetic.vercel.app";
const client="synthetic-client",x={candidate:"a".repeat(40),deployment:"dpl_synthetic",auth0ClientIdSha256:createHash("sha256").update(client).digest("hex")};
const a={issuedAt:"2026-12-09T18:00:00Z",expiresAt:"2026-12-09T19:00:00Z"};
const bindings=expectedE2EBindings(x,a),host=bindings.AGENCY_DB_HOST;
const env={...bindings,PEOS_RUNTIME_ATTESTATION_KEY:key,VERCEL:"1",VERCEL_ENV:"preview",VERCEL_PROJECT_ID:s.project,VERCEL_DEPLOYMENT_ID:x.deployment,VERCEL_URL:origin,VERCEL_GIT_COMMIT_SHA:x.candidate,VERCEL_GIT_COMMIT_REF:"preview",VERCEL_GIT_REPO_OWNER:"alexoaraujo",VERCEL_GIT_REPO_SLUG:"sistema-agenciador",AUTH0_DOMAIN:"synthetic.auth0.com",AUTH0_ISSUER:"https://synthetic.auth0.com/",AUTH0_CLIENT_ID:client,AUTH0_CLIENT_SECRET:"synthetic-auth-secret",AUTH0_SECRET:"e".repeat(64),AGENCY_OWNER_SUB:"synthetic|owner",DATABASE_URL:"postgresql://agenciador_runtime_login:synthetic-db-secret@"+host+"/agenciador?sslmode=verify-full&channel_binding=require"};
const config={domain:env.AUTH0_DOMAIN,issuer:env.AUTH0_ISSUER,clientId:env.AUTH0_CLIENT_ID,clientSecret:env.AUTH0_CLIENT_SECRET,secret:env.AUTH0_SECRET,subject:env.AGENCY_OWNER_SUB,appBaseUrl:env.APP_BASE_URL};
async function fixture(t){
 const base=new URL("./fixtures/peos-runtime-attestation/",import.meta.url),manifest=JSON.parse(await readFile(new URL("manifest.json",base),"utf8"));
 assert.equal(manifest.source,source);
 assert.deepEqual(Object.keys(manifest.files).sort(),["database-binding.mjs","operational-binding.mjs","permanent-runtime-attestation.mjs"]);
 const dir=await mkdtemp(join(tmpdir(),"peos-attestation-interop-"));t.after(()=>rm(dir,{recursive:true,force:true}));
 for(const [name,expected] of Object.entries(manifest.files)){
  const bytes=await readFile(new URL(name+".txt",base));
  const actual=createHash("sha1").update("blob "+bytes.length+"\0").update(bytes).digest("hex");
  assert.equal(actual,expected,"fixture Git blob divergente");
  await writeFile(join(dir,name),bytes,{flag:"wx",mode:0o600});
 }
 return (await import(pathToFileURL(join(dir,"permanent-runtime-attestation.mjs")).href)).attestRuntime;
}
test("consumidor #88 interoperável com servidor #89 exato",async t=>{
 const attest=await fixture(t);let calls=0;
 const fetcher=async(url,options)=>{
  calls++;
  assert.equal(url,"https://"+origin+"/api/peos/runtime-attestation");
  const result=attest(env,config,new Request(url,{method:options.method,headers:options.headers}),now);
  assert.ok(result);
  for(const v of [key,env.DATABASE_URL,env.AUTH0_SECRET,env.AUTH0_CLIENT_SECRET,env.AGENCY_OWNER_SUB,client])assert.ok(!JSON.stringify(result).includes(v));
  return new Response(JSON.stringify(result),{headers:{"content-type":"application/json","cache-control":"private, no-store, max-age=0"}});
 };
 const result=await readRuntimeAttestation({PEOS_RUNTIME_ATTESTATION_KEY:key},x,origin,a,{fetcher,clock:()=>now});
 assert.equal(calls,1);assert.equal(result.result,"PASS_RUNTIME_CONFIGURATION_ATTESTATION_ONLY");assert.equal(result.operationalAdmission,"NOT_ATTESTED");
});
test("servidor #89 rejeita deployment, cliente, expiração e chave divergentes",async t=>{
 const attest=await fixture(t);
 for(const patch of [{VERCEL_DEPLOYMENT_ID:"dpl_other"},{AUTH0_CLIENT_ID:"other"},{AGENCY_OPERATIONAL_LEASE_EXPIRES_AT:"2026-12-09T18:19:00Z"},{PEOS_RUNTIME_ATTESTATION_KEY:"f".repeat(64)},{VERCEL_ENV:"production"}]){
  const fetcher=async(url,o)=>{
   const result=attest({...env,...patch},config,new Request(url,{method:o.method,headers:o.headers}),now);
   assert.equal(result,null);
   return new Response('{"error":"not_found"}',{status:404,headers:{"content-type":"application/json","cache-control":"private, no-store"}});
  };
  await assert.rejects(readRuntimeAttestation({PEOS_RUNTIME_ATTESTATION_KEY:key},x,origin,a,{fetcher,clock:()=>now}),/HOLD_E2E_RUNTIME_ATTESTATION/);
 }
});

test("protected consumer interoperates with installed application implementation",async()=>{
 let calls=0;
 const fetcher=async(url,o)=>{
  calls++;
  const result=installedAttestation(env,config,new Request(url,{method:o.method,headers:o.headers}),now);
  assert.ok(result);
  for(const v of [key,env.DATABASE_URL,env.AUTH0_SECRET,env.AUTH0_CLIENT_SECRET,env.AGENCY_OWNER_SUB,client])assert.ok(!JSON.stringify(result).includes(v));
  return new Response(JSON.stringify(result),{headers:{"content-type":"application/json","cache-control":"private, no-store, max-age=0"}});
 };
 const result=await readRuntimeAttestation({PEOS_RUNTIME_ATTESTATION_KEY:key},x,origin,a,{fetcher,clock:()=>now});
 assert.equal(calls,1);assert.equal(result.result,"PASS_RUNTIME_CONFIGURATION_ATTESTATION_ONLY");assert.equal(result.operationalAdmission,"NOT_ATTESTED");
});
test("installed implementation fails closed for missing key, expired authorization and Production",async()=>{
 for(const patch of [{PEOS_RUNTIME_ATTESTATION_KEY:undefined},{AGENCY_OPERATIONAL_LEASE_EXPIRES_AT:"2026-12-09T18:19:00Z"},{VERCEL_ENV:"production"},{VERCEL_GIT_COMMIT_REF:"development"}]){
  const fetcher=async(url,o)=>{
   const result=installedAttestation({...env,...patch},config,new Request(url,{method:o.method,headers:o.headers}),now);
   assert.equal(result,null);
   return new Response('{"error":"not_found"}',{status:404,headers:{"content-type":"application/json","cache-control":"private, no-store"}});
  };
  await assert.rejects(readRuntimeAttestation({PEOS_RUNTIME_ATTESTATION_KEY:key},x,origin,a,{fetcher,clock:()=>now}),/HOLD_E2E_RUNTIME_ATTESTATION/);
 }
});
