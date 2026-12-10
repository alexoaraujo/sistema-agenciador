import {test} from "node:test";
import assert from "node:assert/strict";
import {generateKeyPairSync,createHash} from "node:crypto";
import {journalObjectKey} from "../scripts/e2e/permanent-e2e-journal-b2.mjs";
import {createSignedCustodyHeadClient,signCustodyHeadResponse} from "../scripts/e2e/permanent-e2e-custody-head-protocol.mjs";
const x={controller:"a".repeat(40),candidate:"b".repeat(40),deployment:"dpl_synthetic",runId:12,attempt:1};
const now=Date.parse("2026-12-09T18:20:00Z");
function head(n){
 const manifestSha256=String(n).repeat(64);
 return {nextSeq:n,manifestSha256,reference:{key:journalObjectKey(x,n,manifestSha256),versionId:"version-"+n,manifestSha256,ciphertextSha256:"c".repeat(64),ciphertextSize:100,writerIdSha256:"d".repeat(64),writtenAt:"2026-12-09T18:00:00Z",retainUntil:"2027-01-08T18:00:00Z"}};
}
function fixture(){
 const {publicKey,privateKey}=generateKeyPairSync("ed25519");
 const expectedPublicKeySha256=createHash("sha256").update(publicKey.export({type:"spki",format:"der"})).digest("hex");
 let stored=null;
 const calls=[];
 const transport=async q=>{
  calls.push(q);
  if(q.operation==="cas"){assert.deepEqual(q.previous,stored);stored=structuredClone(q.candidate)}
  return signCustodyHeadResponse(q,stored,privateKey,now);
 };
 const options={publicKey,expectedPublicKeySha256,transport,clock:()=>now};
 return {options,calls,privateKey,setHead:v=>{stored=v}};
}
test("cabeça assinada, CAS sequencial e nonces únicos",async()=>{
 const f=fixture(),c=createSignedCustodyHeadClient(x,f.options);
 assert.equal(await c.readHead(x),null);
 const h1=head(1),h2=head(2);
 assert.deepEqual(await c.commitHead(x,null,h1),{result:"PASS_CUSTODY_HEAD_CAS_CONTRACT_ONLY",operationalAdmission:"NOT_ATTESTED",head:h1});
 assert.deepEqual(await c.readHead(x),h1);
 assert.deepEqual((await c.commitHead(x,h1,h2)).head,h2);
 assert.deepEqual(await c.readHead(x),h2);
 assert.equal(new Set(f.calls.map(q=>q.nonce)).size,5);
});
test("fingerprint divergente ou chave privada no consumidor rejeitados",()=>{
 const f=fixture();
 for(const patch of [{expectedPublicKeySha256:"0".repeat(64)},{publicKey:f.privateKey}])assert.throws(()=>createSignedCustodyHeadClient(x,{...f.options,...patch}),/HOLD_SIGNED_CUSTODY_HEAD_CONFIG/);
});
test("replay, assinatura alterada e cabeça divergente bloqueiam cliente",async()=>{
 for(const failure of ["replay","signature","rollback"]){
  const f=fixture(),original=f.options.transport;let first,calls=0;
  f.options.transport=async q=>{
   const r=await original(q);calls++;
   if(calls===1)first=structuredClone(r);
   if(calls===4&&failure==="replay")return first;
   if(calls===4&&failure==="signature")return {...r,signature:"0".repeat(128)};
   if(calls===4&&failure==="rollback")return signCustodyHeadResponse(q,null,f.privateKey,now);
   return r;
  };
  const c=createSignedCustodyHeadClient(x,f.options);
  await c.readHead(x);await c.commitHead(x,null,head(1));await c.readHead(x);
  await assert.rejects(c.readHead(x),/HOLD_SIGNED_CUSTODY_HEAD/);
  await assert.rejects(c.readHead(x),/HOLD_SIGNED_CUSTODY_HEAD/);assert.equal(calls,4);
 }
});
test("CAS sem leitura, sequência saltada ou binding incorreto não envia solicitação",async()=>{
 const f=fixture(),c=createSignedCustodyHeadClient(x,f.options);
 await assert.rejects(c.commitHead(x,null,head(1)));assert.equal(f.calls.length,0);
 await c.readHead(x);
 await assert.rejects(c.commitHead({...x,attempt:2},null,head(1)));assert.equal(f.calls.length,1);
 await assert.rejects(c.commitHead(x,null,head(2)),/HOLD_SIGNED_CUSTODY_HEAD/);assert.equal(f.calls.length,1);
});
