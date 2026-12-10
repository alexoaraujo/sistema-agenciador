import {test} from "node:test";
import assert from "node:assert/strict";
import {generateKeyPairSync,createHash} from "node:crypto";
import {e2eScope as s} from "../scripts/e2e/permanent-e2e-contract.mjs";
import {verifyPreparedCustodyConfig,custodyAuthorizationVariable as key} from "../scripts/e2e/permanent-e2e-custody-config.mjs";
import {readProtectedCustodyAuthorization} from "../scripts/e2e/permanent-e2e-preflight.mjs";
const now=Date.parse("2026-12-09T18:20:00Z"),x={controller:"a".repeat(40),candidate:"b".repeat(40),deployment:"dpl_e2e",probeDeployment:"dpl_probe",probeRunId:10,probeAttempt:1,probeReceiptSha256:"c".repeat(64),runId:12,attempt:1,auth0ClientIdSha256:"d".repeat(64)};
const times={issuedAt:"2026-12-09T18:00:00Z",expiresAt:"2026-12-09T19:00:00Z",revoked:false};
const hash=b=>createHash("sha256").update(b).digest("hex"),canonical=o=>JSON.stringify(Object.fromEntries(Object.keys(o).sort().map(k=>[k,o[k]])));
const {publicKey}=generateKeyPairSync("ed25519");
const recipient="age1"+"q".repeat(58),shared=Object.fromEntries(["repository","project","alias","neonProject","neonBranch","neonEndpoint","database"].map(k=>[k,s[k]]));
function fixture(){
 const e={GITHUB_REPOSITORY:s.repository,GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/main",GITHUB_WORKFLOW_REF:s.repository+"/"+s.workflow+"@refs/heads/main",GITHUB_SHA:x.controller,GITHUB_WORKFLOW_SHA:x.controller,GITHUB_RUN_ID:"12",GITHUB_RUN_ATTEMPT:"1",PEOS_GITHUB_READ_TOKEN:"synthetic-read-token",PEOS_PERMANENT_E2E_AUTHORIZATION:canonical({version:1,purpose:"permanent-preview-auth0-e2e",environment:s.environment,...shared,...x,...times}),PEOS_CUSTODY_PUBLIC_KEY:publicKey.export({type:"spki",format:"pem"}),PEOS_CUSTODY_AGE_RECIPIENT:recipient,PEOS_CUSTODY_B2_WRITE_KEY_ID:"writer",PEOS_CUSTODY_B2_WRITE_KEY:"writer-secret",PEOS_CUSTODY_B2_READ_KEY_ID:"reader",PEOS_CUSTODY_B2_READ_KEY:"reader-secret",AGENCY_TOOLCHAIN_MANIFEST_SHA:"e".repeat(64)};
 const cfg={version:1,purpose:"permanent-preview-journal-custody",repository:s.repository,environment:s.environment,...Object.fromEntries(["controller","candidate","deployment","runId","attempt"].map(k=>[k,x[k]])),...times,origin:"https://custody.example.invalid",publicKeySha256:hash(publicKey.export({format:"der",type:"spki"})),recipientSha256:hash(recipient),writerKeyIdSha256:hash("writer"),readerKeyIdSha256:hash("reader"),toolchainManifestSha256:e.AGENCY_TOOLCHAIN_MANIFEST_SHA,awsImageId:"sha256:"+"f".repeat(64)};
 const raw=canonical(cfg);e[key]=raw;return {e,cfg,raw};
}
test("custódia exige configuração canônica independente e fingerprints exatos",()=>{
 const {e,raw}=fixture(),r=verifyPreparedCustodyConfig(e,x,raw,raw,now);
 assert.equal(r.origin,"https://custody.example.invalid");assert.equal(r.expectedOriginSha256,hash(r.origin));assert.equal(r.writer.keyId,"writer");assert.equal(r.reader.keyId,"reader");
 for(const patch of [{PEOS_CUSTODY_AGE_RECIPIENT:"age1"+"p".repeat(58)},{PEOS_CUSTODY_B2_READ_KEY_ID:"writer"},{PEOS_CUSTODY_B2_READ_KEY:"writer-secret"},{AGENCY_TOOLCHAIN_MANIFEST_SHA:"0".repeat(64)},{[key]:undefined}]){
  assert.throws(()=>verifyPreparedCustodyConfig({...e,...patch},x,raw,raw,now),/HOLD_PREPARED_CUSTODY_CONFIG/);
 }
 assert.throws(()=>verifyPreparedCustodyConfig(e,x,raw,raw+" ",now),/HOLD_PREPARED_CUSTODY_CONFIG/);
});
test("configuração revogada, expirada, divergente ou vinculada a outra execução rejeitada",()=>{
 for(const patch of [{revoked:true},{attempt:2},{origin:"http://custody.example.invalid"},{publicKeySha256:"0".repeat(64)},{expiresAt:"2026-12-09T18:50:00Z"},{extra:"invalid"}]){
  const {e,cfg}=fixture(),raw=canonical({...cfg,...patch});e[key]=raw;
  assert.throws(()=>verifyPreparedCustodyConfig(e,x,raw,raw,now),/HOLD_PREPARED_CUSTODY_CONFIG/);
 }
 const {e,raw}=fixture();assert.throws(()=>verifyPreparedCustodyConfig(e,x,raw,raw,Date.parse(times.expiresAt)),/HOLD_PREPARED_CUSTODY_CONFIG/);
});
test("readback usa exclusivamente variável do Environment protegido, sem fallback local",async()=>{
 const {e,raw}=fixture();let n=0;
 const fetcher=async(url,o)=>{n++;assert.equal(url,"https://api.github.com/repos/"+s.repository+"/environments/"+s.environment+"/variables/"+key);assert.equal(o.method,"GET");assert.equal(o.redirect,"error");return new Response(JSON.stringify({name:key,value:raw}),{headers:{"content-type":"application/json"}})};
 assert.equal(await readProtectedCustodyAuthorization(e,x.controller,x,{fetcher}),raw);assert.equal(n,1);
 await assert.rejects(readProtectedCustodyAuthorization({...e,GITHUB_EVENT_NAME:"pull_request"},x.controller,x,{fetcher}),/HOLD_CUSTODY_AUTHORIZATION_READBACK/);assert.equal(n,1);
 await assert.rejects(readProtectedCustodyAuthorization(e,x.controller,x,{fetcher:async()=>new Response(null,{status:404})}),/HOLD_CUSTODY_AUTHORIZATION_READBACK/);
});
