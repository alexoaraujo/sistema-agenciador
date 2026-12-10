import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,chmod,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createHash} from "node:crypto";
import {openLocalJournal} from "../scripts/e2e/permanent-e2e-journal.mjs";
import {buildJournalCheckpoint,recoverJournalCheckpoint} from "../scripts/e2e/permanent-e2e-journal-custody.mjs";
import {packJournalCheckpoint} from "../scripts/e2e/permanent-e2e-journal-envelope.mjs";
import {journalObjectKey} from "../scripts/e2e/permanent-e2e-journal-b2.mjs";
import {recoverIndependentJournal} from "../scripts/e2e/permanent-e2e-journal-recovery.mjs";
const x={controller:"a".repeat(40),candidate:"b".repeat(40),deployment:"dpl_synthetic",runId:12,attempt:1};
const hash=b=>createHash("sha256").update(b).digest("hex");
const canonical=o=>JSON.stringify(Object.fromEntries(Object.keys(o).sort().map(k=>[k,o[k]])));
async function fixture(t){
 const d=await mkdtemp(join(tmpdir(),"peos-recover-"));await chmod(d,0o700);t.after(()=>rm(d,{recursive:true,force:true}));
 const j=await openLocalJournal(d,x);let genesis,journal,checkpoint;
 try{
  const first=j.snapshotBytes();genesis={...buildJournalCheckpoint(first,x),journalBytes:first};
  await j.append({phase:"CREATE_INTENT",resource:"companies",label:"PEOS E2E 12-1-"+"e".repeat(16),fixture:{name:"PEOS E2E 12-1-"+"e".repeat(16),city:"Test",uf:"SP"}});
  journal=j.snapshotBytes();
  checkpoint=buildJournalCheckpoint(journal,x,{manifestBytes:genesis.manifestBytes,journalBytes:first,expectedManifestSha256:genesis.manifestSha256});
 }finally{await j.close()}
 const {manifestBytes,manifestSha256}=checkpoint;
 const cipher=Buffer.concat([Buffer.from("age-encryption.org/v1\n"),Buffer.alloc(64,7)]);
 const reference={key:journalObjectKey(x,2,manifestSha256),versionId:"v1",manifestSha256,ciphertextSha256:hash(cipher),ciphertextSize:cipher.length,writerIdSha256:"d".repeat(64),writtenAt:"2026-12-09T18:00:00Z",retainUntil:"2027-01-08T18:00:00Z"};
 const head={nextSeq:2,manifestSha256,reference},calls=[];
 const options={guard:async()=>{},readHead:async()=>{calls.push("head");return head},readback:async(b,s,m,r)=>{calls.push("readback");assert.deepEqual([b,s,m,r],[x,2,manifestSha256,reference]);return {receipt:{result:"PASS_JOURNAL_B2_READBACK_CONTRACT_ONLY",operationalAdmission:"NOT_ATTESTED",liveExecutionAuthorized:false},ciphertext:cipher}},decrypt:async b=>{calls.push("decrypt");assert.deepEqual(b,cipher);return packJournalCheckpoint(manifestBytes,journal,x,manifestSha256)}};
 return {options,head,calls,journal,checkpoint,genesis};
}
test("recupera intenção pendente sem autorizar limpeza nem mutação",async t=>{
 const f=await fixture(t),r=await recoverIndependentJournal(x,f.options);
 assert.deepEqual(f.calls,["head","readback","decrypt","head"]);
 assert.equal(r.result,"PASS_INDEPENDENT_JOURNAL_RECOVERY_CONTRACT_ONLY");
 assert.equal(r.pendingFixtures,1);assert.equal(r.unresolved[0].phase,"CREATE_INTENT");
 assert.equal(r.cleanupAuthorized,false);assert.equal(r.liveExecutionAuthorized,false);
});
test("cabeça ausente, alterada ou ciphertext divergente mantêm HOLD",async t=>{
 for(const mode of ["absent","changed","cipher"]){
  const f=await fixture(t);let n=0;
  if(mode==="absent")f.options.readHead=async()=>null;
  if(mode==="changed")f.options.readHead=async()=>++n===1?f.head:null;
  if(mode==="cipher")f.options.readback=async()=>({receipt:{result:"PASS_JOURNAL_B2_READBACK_CONTRACT_ONLY",operationalAdmission:"NOT_ATTESTED",liveExecutionAuthorized:false},ciphertext:Buffer.alloc(100)});
  await assert.rejects(recoverIndependentJournal(x,f.options),/HOLD_INDEPENDENT_JOURNAL_RECOVERY/);
  if(mode!=="changed")assert.ok(!f.calls.includes("decrypt"));
 }
});
test("gênese e checkpoint subsequente rejeitam predecessor inválido mesmo com hash correspondente",async t=>{
 const f=await fixture(t);
 for(const [m,j,prev] of [[f.genesis.manifestBytes,f.genesis.journalBytes,"f".repeat(64)],[f.checkpoint.manifestBytes,f.journal,null]]){
  const v=JSON.parse(m);v.previousManifestSha256=prev;const bytes=Buffer.from(canonical(v)+"\n");
  assert.throws(()=>recoverJournalCheckpoint(bytes,j,x,hash(bytes)),/HOLD_JOURNAL_CHECKPOINT_RECOVERY/);
 }
});
