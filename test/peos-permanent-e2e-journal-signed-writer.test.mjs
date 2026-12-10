import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash,generateKeyPairSync} from "node:crypto";
import {createSignedJournalWriter} from "../scripts/e2e/permanent-e2e-journal-signed-writer.mjs";
import {signUploadReservation} from "../scripts/e2e/permanent-e2e-custody-head-protocol.mjs";
const x={controller:"a".repeat(40),candidate:"b".repeat(40),deployment:"dpl_synthetic",runId:12,attempt:1};
const hash=b=>createHash("sha256").update(b).digest("hex");
const bytes=Buffer.concat([Buffer.from("age-encryption.org/v1\n"),Buffer.alloc(64,7)]);
const manifestSha256="c".repeat(64),envelope={manifestSha256,ciphertext:bytes,ciphertextSha256:hash(bytes),ciphertextSize:bytes.length,operationalAdmission:"NOT_ATTESTED",liveExecutionAuthorized:false};
const now=Date.parse("2026-12-09T18:20:00Z");
function fixture({tamper=false,lost=false}={}){
 const {publicKey,privateKey}=generateKeyPairSync("ed25519"),calls=[];
 const writer=createSignedJournalWriter(x,{guard:async()=>{},readHead:async()=>null,publicKey,expectedPublicKeySha256:hash(publicKey.export({type:"spki",format:"der"})),clock:()=>now,transport:async q=>{
  calls.push("reserve");assert.equal(q.operation,"reserve");assert.equal(q.candidate.ciphertextSha256,hash(bytes));
  if(lost)throw Error("lost");
  const r=signUploadReservation(q,q.candidate,privateKey,now);
  return tamper?{...r,signature:"0".repeat(128)}:r;
 },createWriterAdapters:async()=>({readScope:async()=>({result:"PASS_JOURNAL_B2_AUTHENTICATED_SCOPE_ONLY",mode:"write",keyIdSha256:"d".repeat(64),operationalAdmission:"NOT_ATTESTED",liveExecutionAuthorized:false}),putObject:async(args,b)=>{calls.push("put");assert.deepEqual(b,bytes);assert.equal(args.objectLockMode,"COMPLIANCE");return {VersionId:"v1"}}})});
 return {writer,calls};
}
test("reserva Ed25519 confirmada antes do PUT B2",async()=>{
 const f=fixture();const r=await f.writer(x,1,manifestSha256,envelope);
 assert.deepEqual(f.calls,["reserve","put"]);assert.equal(r.versionId,"v1");assert.equal(r.ciphertextSha256,hash(bytes));
});
test("perda de recibo ou assinatura inválida impede upload e nova tentativa",async()=>{
 for(const mode of [{tamper:true},{lost:true}]){
  const f=fixture(mode);
  await assert.rejects(f.writer(x,1,manifestSha256,envelope),/HOLD_SIGNED_JOURNAL_WRITE/);
  await assert.rejects(f.writer(x,1,manifestSha256,envelope),/HOLD_SIGNED_JOURNAL_WRITE/);
  assert.deepEqual(f.calls,["reserve"]);
 }
});
