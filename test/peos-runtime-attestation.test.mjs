import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {route,signRuntimeChallenge,attestRuntime,attestRuntimeRequest,verifyRuntimeAttestation} from "../lib/permanent-runtime-attestation.mjs";
const now=Date.parse("2026-12-09T18:20:00Z"),at=String(now/1000),nonce="c".repeat(64),key="d".repeat(64);
const x={project:"prj_I7D83LpNZQRk3i2ljbeiCFNqTCkx",candidate:"a".repeat(40),deployment:"dpl_synthetic",origin:"synthetic.vercel.app"};
const h="ep-old-recipe-b6ejcurh.c-2.sa-east-1.aws.neon.tech";
const bindings={PEOS_PREVIEW_BUILD_APPROVED_SHA:x.candidate,AGENCY_OPERATIONAL_APPROVED_SHA:x.candidate,AGENCY_RUNTIME_PROFILE:"permanent-preview",AGENCY_OPERATIONAL_API_ENABLED:"true",AGENCY_OPERATIONAL_BRANCH_ID:"br-quiet-feather-b6j6fdvc",AGENCY_OPERATIONAL_ENDPOINT_ID:"ep-old-recipe-b6ejcurh",AGENCY_DB_HOST:h,AGENCY_OPERATIONAL_DB_HOST:h,APP_BASE_URL:"https://sistema-agenciador-peos-p2-git-preview-aoa4.vercel.app",AGENCY_OPERATIONAL_AUTHORIZATION_ISSUED_AT:"2026-12-09T18:00:00Z",AGENCY_OPERATIONAL_LEASE_EXPIRES_AT:"2026-12-09T19:00:00Z"};
const env={...bindings,PEOS_RUNTIME_ATTESTATION_KEY:key,VERCEL:"1",VERCEL_ENV:"preview",VERCEL_PROJECT_ID:x.project,VERCEL_DEPLOYMENT_ID:x.deployment,VERCEL_URL:x.origin,VERCEL_GIT_COMMIT_SHA:x.candidate,VERCEL_GIT_COMMIT_REF:"preview",VERCEL_GIT_REPO_OWNER:"alexoaraujo",VERCEL_GIT_REPO_SLUG:"sistema-agenciador",AUTH0_DOMAIN:"synthetic.auth0.com",AUTH0_ISSUER:"https://synthetic.auth0.com/",AUTH0_CLIENT_ID:"synthetic-client",AUTH0_CLIENT_SECRET:"synthetic-auth-secret",AUTH0_SECRET:"e".repeat(64),AGENCY_OWNER_SUB:"synthetic|owner",DATABASE_URL:"postgresql://agenciador_runtime_login:synthetic-db-secret@"+h+"/agenciador?sslmode=verify-full&channel_binding=require"};
const config={domain:env.AUTH0_DOMAIN,issuer:env.AUTH0_ISSUER,clientId:env.AUTH0_CLIENT_ID,clientSecret:env.AUTH0_CLIENT_SECRET,secret:env.AUTH0_SECRET,subject:env.AGENCY_OWNER_SUB,appBaseUrl:env.APP_BASE_URL};
const digest=createHash("sha256").update(config.clientId).digest("hex");
const req=(patch={},url="https://"+x.origin+route,method="POST")=>new Request(url,{method,headers:{"x-peos-nonce":nonce,"x-peos-at":at,"x-peos-proof":signRuntimeChallenge(key,x,nonce,at),...patch}});
const good=()=>attestRuntime(env,config,req(),now);
const verify=(r,n=nonce,t=at,b=bindings,d=digest,k=key,instant=now)=>verifyRuntimeAttestation(r,k,x,n,t,b,d,instant);
test("prova de configuração efetiva com desafio, sem valores secretos",()=>{
 const r=good();assert.ok(r);assert.equal(verify(r).operationalAdmission,"NOT_ATTESTED");
 for(const v of [env.DATABASE_URL,env.AUTH0_CLIENT_SECRET,env.AUTH0_SECRET,env.AUTH0_CLIENT_ID,env.AGENCY_OWNER_SUB,key])assert.ok(!JSON.stringify(r).includes(v));
});
for(const [name,patch] of Object.entries({production:{VERCEL_ENV:"production"},development:{VERCEL_GIT_COMMIT_REF:"development"},project:{VERCEL_PROJECT_ID:"prj_other"},deployment:{VERCEL_DEPLOYMENT_ID:"dpl_other"},sha:{VERCEL_GIT_COMMIT_SHA:"b".repeat(40)},build:{PEOS_PREVIEW_BUILD_APPROVED_SHA:"b".repeat(40)},disabled:{AGENCY_OPERATIONAL_API_ENABLED:"false"},expired:{AGENCY_OPERATIONAL_LEASE_EXPIRES_AT:"2026-12-09T18:19:59Z"},legacy:{AGENCY_RUNTIME_PROFILE:"legacy-disposable"},database:{DATABASE_URL:env.DATABASE_URL.replace("/agenciador?","/agenciador_db?")},key:{PEOS_RUNTIME_ATTESTATION_KEY:""},sharedKey:{PEOS_RUNTIME_ATTESTATION_KEY:env.AUTH0_SECRET},auth:{AUTH0_CLIENT_ID:"other"},alias:{APP_BASE_URL:"https://other.vercel.app"}}))test("rejeita runtime "+name,()=>assert.equal(attestRuntime({...env,...patch},config,req(),now),null));
test("rejeita ausência de configuração Auth0",()=>assert.equal(attestRuntime(env,null,req(),now),null));
test("rejeita desafio falso, vencido, nonce diferente, origem e método",()=>{
 for(const r of [req({"x-peos-proof":"0".repeat(64)}),req({"x-peos-at":String(now/1000-31)}),req({"x-peos-nonce":"f".repeat(64)}),req({},"https://other.vercel.app"+route),req({},"https://"+x.origin+route+"?x=1"),req({},"https://"+x.origin+route,"GET"),new Request("https://"+x.origin+route,{method:"POST",body:"x",headers:req().headers})])assert.equal(attestRuntime(env,config,r,now),null);
});
test("verificador rejeita adulteração, replay de outro nonce, digest e chave divergentes",()=>{
 const r=good();
 for(const v of [{...r,signature:"0".repeat(64)},{...r,payload:{...r.payload,deployment:"dpl_other"}},{...r,payload:{...r.payload,buildBindings:{...bindings,AGENCY_OPERATIONAL_API_ENABLED:"false"}}}])assert.throws(()=>verify(v),/HOLD_RUNTIME_ATTESTATION/);
 assert.throws(()=>verify(r,"f".repeat(64)));
 assert.throws(()=>verify(r,nonce,at,bindings,"0".repeat(64)));
 assert.throws(()=>verify(r,nonce,at,bindings,digest,"f".repeat(64)));
 assert.throws(()=>verify(r,nonce,at,bindings,digest,key,now+31000));
});

test("reject mutable alias even with a correctly signed challenge",()=>{
 const origin=new URL(env.APP_BASE_URL).hostname;
 const identity={...x,origin};
 const request=new Request("https://"+origin+route,{method:"POST",headers:{"x-peos-nonce":nonce,"x-peos-at":at,"x-peos-proof":signRuntimeChallenge(key,identity,nonce,at)}});
 assert.equal(attestRuntime({...env,VERCEL_URL:origin},config,request,now),null);
});
test("reject mismatched Auth0 secrets and reuse of attestation key",()=>{
 for(const patch of [{clientSecret:"other"},{secret:"other"}])assert.equal(attestRuntime(env,{...config,...patch},req(),now),null);
 assert.equal(attestRuntime({...env,AUTH0_CLIENT_SECRET:key},{...config,clientSecret:key},req(),now),null);
});
test("reject empty query and fragment delimiters",()=>{
 for(const suffix of ["?","#"])assert.equal(attestRuntime(env,config,req({},"https://"+x.origin+route+suffix),now),null);
});

// Foundation installs the locked Next.js version before running this suite.
// Only the external HTTPS origin is supplied here. The HTTP body goes through
// the same Node adapter as the application, including an empty POST stream.
test("signed empty HTTP POST survives the Next.js adapter, rejects bytes and recovers",async t=>{
 const {createServer}=await import("node:http");
 const {once}=await import("node:events");
 const {NodeNextRequest}=await import("next/dist/server/base-http/node.js");
 const {NextRequestAdapter}=await import("next/dist/server/web/spec-extension/adapters/next-request.js");
 const {addRequestMeta}=await import("next/dist/server/request-meta.js");
 const server=createServer(async(incoming,outgoing)=>{
  try{
   const nodeRequest=new NodeNextRequest(incoming);
   addRequestMeta(nodeRequest,"initURL","https://"+x.origin+route);
   const request=NextRequestAdapter.fromNodeNextRequest(nodeRequest,new AbortController().signal);
   const result=await attestRuntimeRequest(env,config,request,()=>now);
   outgoing.writeHead(result?200:404).end(JSON.stringify(result));
  }catch{outgoing.writeHead(500).end()}
 });
 server.listen(0,"127.0.0.1");
 await once(server,"listening");
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 for(const [body,status] of [[undefined,200],["x",404],[undefined,200]]){
  const response=await fetch("http://127.0.0.1:"+server.address().port+route,{method:"POST",headers:req().headers,body});
  assert.equal(response.status,status);
  const proof=await response.json();
  if(status===200)assert.equal(verify(proof).operationalAdmission,"NOT_ATTESTED");
  else assert.equal(proof,null);
 }
});

test("HTTP rejects inconsistent framing, bytes, read errors, abort and expiry at EOF",async()=>{
 const stream=(body,headers={},signal)=>new Request(req().url,{
  method:"POST",headers:{...Object.fromEntries(req().headers),...headers},body,duplex:"half",signal
 });
 const empty=()=>new ReadableStream({start(c){c.close()}});
 const broken=new ReadableStream({start(c){c.error(Error("read failed"))}});
 const consumed=stream(empty());
 await consumed.text();
 for(const request of [stream(empty(),{"content-length":"1"}),stream(empty(),{"transfer-encoding":"chunked"}),
   stream("x",{"content-length":"0"}),stream(broken),stream(empty(),{},AbortSignal.abort()),consumed]){
  assert.equal(await attestRuntimeRequest(env,config,request,()=>now),null);
 }
 assert.equal(await attestRuntimeRequest(env,config,stream(empty()),()=>now+31000),null);
 assert.deepEqual(await attestRuntimeRequest(env,config,stream(empty()),()=>now),good());
});

test("stalled body is cancelled and subsequent signed POST succeeds",async()=>{
 let cancelled=false;
 const body=new ReadableStream({cancel(){cancelled=true}});
 const request=new Request(req().url,{method:"POST",headers:req().headers,body,duplex:"half"});
 assert.equal(await attestRuntimeRequest(env,config,request,()=>now),null);
 assert.equal(cancelled,true);
 assert.deepEqual(await attestRuntimeRequest(env,config,req(),()=>now),good());
});
