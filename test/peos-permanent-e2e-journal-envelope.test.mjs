import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,readFile,rm,chmod} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createHash} from "node:crypto";
import {openLocalJournal} from "../scripts/e2e/permanent-e2e-journal.mjs";
import {buildJournalCheckpoint} from "../scripts/e2e/permanent-e2e-journal-custody.mjs";
import {packJournalCheckpoint,unpackJournalCheckpoint,encryptJournalCheckpoint,decryptJournalCheckpoint} from "../scripts/e2e/permanent-e2e-journal-envelope.mjs";
const x={controller:"a".repeat(40),candidate:"b".repeat(40),deployment:"dpl_synthetic",runId:12,attempt:1};
const hash=b=>createHash("sha256").update(b).digest("hex");
const recipient="age1"+"q".repeat(58),expectedRecipientSha256=hash(recipient);
// Fixture de transporte apenas: não é ciphertext age válido.
const fakeCipher=Buffer.concat([Buffer.from("age-encryption.org/v1\n"),Buffer.alloc(64,7)]);
async function fixture(t){
 const d=await mkdtemp(join(tmpdir(),"peos-envelope-"));await chmod(d,0o700);t.after(()=>rm(d,{recursive:true,force:true}));
 const j=await openLocalJournal(d,x);await j.close();
 const journal=await readFile(join(d,"peos-e2e-12-1.jsonl"));
 return {journal,...buildJournalCheckpoint(journal,x)};
}
test("envelope canônico preserva manifesto e journal",async t=>{
 const f=await fixture(t),b=packJournalCheckpoint(f.manifestBytes,f.journal,x,f.manifestSha256);
 const r=unpackJournalCheckpoint(b,x,f.manifestSha256);
 assert.deepEqual(r.manifest,f.manifestBytes);assert.deepEqual(r.journal,f.journal);
 assert.equal(r.recovered.operationalAdmission,"NOT_ATTESTED");
 for(const bad of [b.subarray(0,-1),Buffer.concat([b,Buffer.from("x")]),Buffer.alloc(b.length),Buffer.from(b).fill(255,20,24)]){
  assert.throws(()=>unpackJournalCheckpoint(bad,x,f.manifestSha256),/HOLD_JOURNAL_ENVELOPE_UNPACK/);
 }
 const changed=Buffer.from(b);changed[changed.length-2]^=1;
 assert.throws(()=>unpackJournalCheckpoint(changed,x,f.manifestSha256));
 assert.throws(()=>unpackJournalCheckpoint(b,{...x,attempt:2},f.manifestSha256));
 assert.throws(()=>unpackJournalCheckpoint(b,x,"0".repeat(64)));
});
test("contrato de encrypt/decrypt vincula destinatário, manifesto e ciphertext",async t=>{
 const f=await fixture(t);let captured,plain;
 const r=await encryptJournalCheckpoint(f.manifestBytes,f.journal,x,f.manifestSha256,{recipient,expectedRecipientSha256,encrypt:async(b,v)=>{
  assert.equal(v,recipient);captured=b;plain=Buffer.from(b);return fakeCipher;
 }});
 assert.equal(r.ciphertextSha256,hash(fakeCipher));assert.equal(r.liveExecutionAuthorized,false);
 assert.ok(captured.every(v=>v===0));
 const restored=await decryptJournalCheckpoint(r.ciphertext,x,f.manifestSha256,r.ciphertextSha256,{decrypt:async b=>{assert.deepEqual(b,fakeCipher);return plain}});
 assert.deepEqual(restored.journal,f.journal);assert.ok(plain.every(v=>v===0));
});
test("falha antes de transporte em digest, destinatário ou conteúdo divergente",async t=>{
 const f=await fixture(t);let called=0;
 const encrypt=async()=>{called++;return fakeCipher};
 await assert.rejects(encryptJournalCheckpoint(f.manifestBytes,f.journal,x,f.manifestSha256,{recipient,expectedRecipientSha256:"0".repeat(64),encrypt}),/HOLD_JOURNAL_ENCRYPTION/);
 await assert.rejects(encryptJournalCheckpoint(f.manifestBytes,f.journal,x,"0".repeat(64),{recipient,expectedRecipientSha256,encrypt}),/HOLD_JOURNAL_ENCRYPTION/);
 assert.equal(called,0);
 await assert.rejects(encryptJournalCheckpoint(f.manifestBytes,f.journal,x,f.manifestSha256,{recipient,expectedRecipientSha256,encrypt:async()=>Buffer.alloc(128)}),/HOLD_JOURNAL_ENCRYPTION/);
 const decrypt=async()=>{called++;return Buffer.alloc(1)};
 await assert.rejects(decryptJournalCheckpoint(fakeCipher,x,f.manifestSha256,"0".repeat(64),{decrypt}),/HOLD_JOURNAL_DECRYPTION/);
 assert.equal(called,0);
 await assert.rejects(decryptJournalCheckpoint(fakeCipher,x,f.manifestSha256,hash(fakeCipher),{decrypt}),/HOLD_JOURNAL_DECRYPTION/);
});
