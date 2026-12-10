import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,chmod,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {generateKeyPairSync,createHash} from "node:crypto";
import {initializeCustodyLedger,openCustodyLedger} from "../scripts/e2e/permanent-e2e-custody-ledger.mjs";
import {createCustodyHeadPublisher} from "../scripts/e2e/permanent-e2e-custody-head-publisher.mjs";
import {createSignedCustodyHeadClient,createSignedUploadReservationClient} from "../scripts/e2e/permanent-e2e-custody-head-protocol.mjs";
import {journalObjectKey} from "../scripts/e2e/permanent-e2e-journal-b2.mjs";
const x={controller:"a".repeat(40),candidate:"b".repeat(40),deployment:"dpl_synthetic",runId:12,attempt:1};
const now=Date.parse("2026-12-09T18:20:00Z"),clock=()=>now;
const hash=b=>createHash("sha256").update(b).digest("hex");
const canonical=v=>JSON.stringify(v,(_,o)=>o&&typeof o==="object"&&!Array.isArray(o)?Object.fromEntries(Object.keys(o).sort().map(k=>[k,o[k]])):o);
const bytes=Buffer.alloc(100,7),manifestSha256="c".repeat(64);
const head={nextSeq:1,manifestSha256,reference:{key:journalObjectKey(x,1,manifestSha256),versionId:"v1",manifestSha256,ciphertextSha256:hash(bytes),ciphertextSize:bytes.length,writerIdSha256:"d".repeat(64),writtenAt:"2026-12-09T18:00:00Z",retainUntil:"2027-01-08T18:00:00Z"}};
const reservation={nextSeq:head.nextSeq,manifestSha256:head.manifestSha256,key:head.reference.key,ciphertextSha256:head.reference.ciphertextSha256,ciphertextSize:head.reference.ciphertextSize};
async function fixture(t,preReserve=true){
 const root=await mkdtemp(join(tmpdir(),"peos-publisher-"));await chmod(root,0o700);t.after(()=>rm(root,{recursive:true,force:true}));
 initializeCustodyLedger(root);let ledger=openCustodyLedger(root);t.after(()=>ledger.close());
 if(preReserve)ledger.reserveUpload(x,null,reservation);
 const {publicKey,privateKey}=generateKeyPairSync("ed25519");
 const principal=Object.freeze({synthetic:true});
 let authorized=true,validObject=true,checks=0;
 const options={privateKey,clock,authorize:async(p,q)=>{assert.equal(p,principal);return {result:authorized?"PASS_CUSTODY_PUBLISHER_AUTHORIZATION_CONTRACT_ONLY":"HOLD",operationalAdmission:"NOT_ATTESTED",requestSha256:hash(canonical(q))}},verifyCandidate:async(b,h)=>{checks++;assert.deepEqual(b,x);assert.deepEqual(h,head);return {receipt:{result:"PASS_JOURNAL_B2_READBACK_CONTRACT_ONLY",operationalAdmission:"NOT_ATTESTED",liveExecutionAuthorized:false},ciphertext:validObject?bytes:Buffer.alloc(100)}}};
 let publisher=createCustodyHeadPublisher({...options,ledger});
 const client=()=>createSignedCustodyHeadClient(x,{publicKey,expectedPublicKeySha256:hash(publicKey.export({type:"spki",format:"der"})),transport:q=>publisher(q,principal),clock});
 const reserve=(transform=r=>r)=>createSignedUploadReservationClient(x,{publicKey,expectedPublicKeySha256:hash(publicKey.export({type:"spki",format:"der"})),transport:async q=>transform(await publisher(q,principal)),clock});
 return {client,reserve,read:()=>ledger.read(x),checks:()=>checks,revoke:()=>{authorized=false},corrupt:()=>{validObject=false},restart:()=>{ledger.close();ledger=openCustodyLedger(root);publisher=createCustodyHeadPublisher({...options,ledger})}};
}
test("publicador assina somente depois de readback independente e CAS persistido",async t=>{
 const f=await fixture(t),c=f.client();assert.equal(await c.readHead(x),null);
 assert.deepEqual((await c.commitHead(x,null,head)).head,head);assert.equal(f.checks(),1);assert.deepEqual(f.read(),head);
 f.restart();assert.deepEqual(await f.client().readHead(x),head);
});
test("readback adulterado não confirma checkpoint",async t=>{
 const f=await fixture(t),c=f.client();await c.readHead(x);f.corrupt();
 await assert.rejects(c.commitHead(x,null,head),/HOLD_SIGNED_CUSTODY_HEAD/);assert.equal(f.read(),null);
});
test("revogação impede confirmação e nova leitura",async t=>{
 const f=await fixture(t),c=f.client();await c.readHead(x);f.revoke();
 await assert.rejects(c.commitHead(x,null,head),/HOLD_SIGNED_CUSTODY_HEAD/);assert.equal(f.read(),null);assert.equal(f.checks(),0);
});

test("reserva assinada real antecede CAS e sobrevive ao reinício",async t=>{
 const f=await fixture(t,false),c=f.client();assert.equal(await c.readHead(x),null);
 const r=await f.reserve()(null,reservation);assert.equal(r.result,"PASS_SIGNED_UPLOAD_RESERVATION_CONTRACT_ONLY");assert.deepEqual(r.reservation,reservation);
 assert.equal(f.read(),null);f.restart();
 assert.deepEqual((await c.commitHead(x,null,head)).head,head);
});
test("perda da confirmação assinada impede nova reserva mesmo após reinício",async t=>{
 const f=await fixture(t,false);
 await assert.rejects(f.reserve(()=>{throw Error("lost")})(null,reservation),/HOLD_SIGNED_UPLOAD_RESERVATION/);
 f.restart();await assert.rejects(f.reserve()(null,reservation),/HOLD_SIGNED_UPLOAD_RESERVATION/);
 f.restart();assert.equal(f.read(),null);
});
test("recibo adulterado e revogação são rejeitados",async t=>{
 const f=await fixture(t,false);
 await assert.rejects(f.reserve(r=>({...r,signature:"0".repeat(128)}))(null,reservation),/HOLD_SIGNED_UPLOAD_RESERVATION/);
 const g=await fixture(t,false);g.revoke();
 await assert.rejects(g.reserve()(null,reservation),/HOLD_SIGNED_UPLOAD_RESERVATION/);
 assert.equal(g.read(),null);
});
