import {test} from "node:test";
import assert from "node:assert/strict";
import {generateKeyPairSync,createHash,sign} from "node:crypto";
import {e2eScope as s} from "../scripts/e2e/permanent-e2e-contract.mjs";
import {createCustodyHttpTransport,createCustodyHttpHandler,custodyRequestAudience} from "../scripts/e2e/permanent-e2e-custody-http.mjs";
import {createCustodyOidcAuthenticator} from "../scripts/e2e/permanent-e2e-custody-oidc.mjs";
import {createSignedCustodyHeadClient,signCustodyHeadResponse} from "../scripts/e2e/permanent-e2e-custody-head-protocol.mjs";
const x={controller:"a".repeat(40),candidate:"b".repeat(40),deployment:"dpl_synthetic",runId:12,attempt:1};
const now=Date.parse("2026-12-09T18:20:00Z"),clock=()=>now,seconds=now/1000;
const origin="https://custody.example.invalid",hash=b=>createHash("sha256").update(b).digest("hex");
const repositoryId="123",ownerId="456",subject="repo:"+s.repository+":environment:"+s.environment;
const rsa=generateKeyPairSync("rsa",{modulusLength:2048}),ed=generateKeyPairSync("ed25519");
const jwk={...rsa.publicKey.export({format:"jwk"}),kid:"test-key",alg:"RS256",use:"sig"};
const b64=v=>Buffer.from(JSON.stringify(v)).toString("base64url");
function token(audience,patch={},header={}){
 const p={iss:"https://token.actions.githubusercontent.com",aud:audience,sub:subject,repository:s.repository,repository_id:repositoryId,repository_owner_id:ownerId,environment:s.environment,event_name:"workflow_dispatch",ref:"refs/heads/main",ref_type:"branch",sha:x.controller,workflow_ref:s.repository+"/"+s.workflow+"@refs/heads/main",workflow_sha:x.controller,run_id:"12",run_attempt:"1",runner_environment:"github-hosted",iat:seconds,nbf:seconds,exp:seconds+300,jti:"synthetic",...patch};
 const input=b64({alg:"RS256",kid:jwk.kid,typ:"JWT",...header})+"."+b64(p);
 return input+"."+sign("RSA-SHA256",Buffer.from(input),rsa.privateKey).toString("base64url");
}
const request={version:1,purpose:"permanent-e2e-custody-head",binding:x,operation:"read",nonce:"c".repeat(64),issuedAt:now,previous:null,candidate:null};
function fixture(){
 let published=0,keyReads=0;
 const authenticate=createCustodyOidcAuthenticator({repositoryId,ownerId,subject,clock,fetcher:async(url,o)=>{
  assert.equal(url,"https://token.actions.githubusercontent.com/.well-known/jwks");assert.equal(o.redirect,"error");assert.equal(o.headers.Authorization,undefined);keyReads++;
  return new Response(JSON.stringify({keys:[jwk]}),{headers:{"content-type":"application/json"}});
 }});
 const expectedOriginSha256=hash(origin);
 const handler=createCustodyHttpHandler({origin,expectedOriginSha256,clock,authenticate,publish:async(q,p)=>{
  assert.equal(p.runId,x.runId);assert.equal(p.controller,x.controller);assert.equal(p.token,undefined);published++;
  return signCustodyHeadResponse(q,null,ed.privateKey,now);
 }});
 const transport=createCustodyHttpTransport({origin,expectedOriginSha256,clock,getIdentityToken:async aud=>token(aud),fetcher:async(url,o)=>{
  assert.equal(url,origin+"/v1/peos/custody-head");assert.equal(o.redirect,"error");assert.equal(o.credentials,"omit");return handler(new Request(url,o));
 }});
 return {authenticate,handler,transport,published:()=>published,keyReads:()=>keyReads};
}
test("HTTP + GitHub OIDC RS256 + recibo Ed25519 com assinatura real e dados sintéticos",async()=>{
 const f=fixture(),c=createSignedCustodyHeadClient(x,{publicKey:ed.publicKey,expectedPublicKeySha256:hash(ed.publicKey.export({format:"der",type:"spki"})),transport:f.transport,clock});
 assert.equal(await c.readHead(x),null);assert.equal(f.published(),1);assert.equal(f.keyReads(),1);
});
test("audience, Environment, SHA, run, expiração e assinatura divergentes rejeitados",async()=>{
 const f=fixture(),aud=custodyRequestAudience(request);
 for(const patch of [{aud:"other"},{environment:"other"},{sha:"d".repeat(40)},{run_attempt:"2"},{repository_id:"999"},{exp:seconds},{sub:"other"},{event_name:"pull_request"}])await assert.rejects(f.authenticate(token(aud,patch),request),/HOLD_CUSTODY_OIDC_IDENTITY/);
 await assert.rejects(f.authenticate(token(aud,{}, {jku:"https://evil.invalid"}),request),/HOLD_CUSTODY_OIDC_IDENTITY/);
 const parts=token(aud).split(".");parts[2]=Buffer.alloc(256,1).toString("base64url");
 await assert.rejects(f.authenticate(parts.join("."),request),/HOLD_CUSTODY_OIDC_IDENTITY/);
 await assert.rejects(f.authenticate(token(aud),{...request,nonce:"d".repeat(64)}),/HOLD_CUSTODY_OIDC_IDENTITY/);
});
test("origem não autorizada, redirect e perda de resposta não são repetidos",async()=>{
 assert.throws(()=>createCustodyHttpTransport({origin,expectedOriginSha256:"0".repeat(64),getIdentityToken:async()=>""}));
 let calls=0;
 const transport=createCustodyHttpTransport({origin,expectedOriginSha256:hash(origin),clock,getIdentityToken:async aud=>token(aud),fetcher:async()=>{calls++;return new Response(null,{status:302,headers:{location:"https://evil.invalid"}})}});
 await assert.rejects(transport(request),/HOLD_CUSTODY_HTTP_TRANSPORT/);assert.equal(calls,1);
});
test("handler rejeita JSON não canônico sem publicar",async()=>{
 const f=fixture(),r=await f.handler(new Request(origin+"/v1/peos/custody-head",{method:"POST",headers:{"content-type":"application/json",authorization:"Bearer "+token(custodyRequestAudience(request))},body:JSON.stringify(request)}));
 assert.equal(r.status,403);assert.equal(f.published(),0);
});
