import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,readFile,rm,chmod} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createHash} from "node:crypto";
import {openCustodiedJournal} from "../scripts/e2e/permanent-e2e-journal-coordinator.mjs";
import {inspectJournal} from "../scripts/e2e/permanent-e2e-journal.mjs";
import {journalObjectKey} from "../scripts/e2e/permanent-e2e-journal-b2.mjs";
const x={controller:"a".repeat(40),candidate:"b".repeat(40),deployment:"dpl_synthetic",runId:12,attempt:1};
const hash=b=>createHash("sha256").update(b).digest("hex");
const label="PEOS E2E 12-1-"+"c".repeat(16),intent={phase:"CREATE_INTENT",resource:"companies",label,fixture:{name:label,city:"Santos",uf:"SP"}};
async function fixture(t){
 const d=await mkdtemp(join(tmpdir(),"peos-coordinator-"));await chmod(d,0o700);t.after(()=>rm(d,{recursive:true,force:true}));
 const recipient="age1"+"q".repeat(58),calls=[],objects=new Map();
 let head=null;
 const options={
  guard:async()=>{},
  recipient,expectedRecipientSha256:hash(recipient),
  encrypt:async plain=>Buffer.concat([Buffer.from("age-encryption.org/v1\n"),Buffer.from(hash(plain))]),
  readHead:async()=>head,
  publish:async(b,seq,m,envelope)=>{
   calls.push("publish:"+seq);const key=journalObjectKey(b,seq,m);
   objects.set(key,Buffer.from(envelope.ciphertext));
   return {key,versionId:"version-"+seq,manifestSha256:m,ciphertextSha256:envelope.ciphertextSha256,ciphertextSize:envelope.ciphertextSize,writerIdSha256:"d".repeat(64),writtenAt:"2026-12-09T18:00:00Z",retainUntil:"2027-01-08T18:00:00Z"};
  },
  readback:async(_b,seq,_m,r)=>{calls.push("readback:"+seq);return {receipt:{result:"PASS_JOURNAL_B2_READBACK_CONTRACT_ONLY",operationalAdmission:"NOT_ATTESTED",liveExecutionAuthorized:false},ciphertext:Buffer.from(objects.get(r.key))}},
  commitHead:async(_b,expected,next)=>{assert.deepEqual(expected,head);calls.push("commit:"+next.nextSeq);head=next;return {result:"PASS_CUSTODY_HEAD_CAS_CONTRACT_ONLY",operationalAdmission:"NOT_ATTESTED",head}},
 };
 return {d,options,calls,getHead:()=>head,setHead:v=>{head=v}};
}
test("gênese e intenção somente retornam após readback e confirmação da cabeça",async t=>{
 const f=await fixture(t),j=await openCustodiedJournal(f.d,x,f.options);
 try{
  const r=await j.append(intent);
  assert.equal(r.result,"PASS_CUSTODIED_JOURNAL_CONTRACT_ONLY");assert.equal(r.nextSeq,2);assert.equal(r.liveExecutionAuthorized,false);
  assert.deepEqual(f.calls,["publish:1","readback:1","commit:1","publish:2","readback:2","commit:2"]);
  assert.equal(f.getHead().manifestSha256,r.manifestSha256);
 }finally{await j.close()}
});
test("readback falho após fsync preserva intenção local, bloqueia próximos eventos e não retenta",async t=>{
 const g=await fixture(t),original=g.options.readback;
 g.options.readback=async(...args)=>args[1]===2?{receipt:{result:"HOLD"},ciphertext:Buffer.alloc(64)}:original(...args);
 const k=await openCustodiedJournal(g.d,x,g.options);
 try{
  await assert.rejects(k.append(intent),/HOLD_CUSTODIED_JOURNAL_APPEND/);
  await assert.rejects(k.append(intent),/HOLD_CUSTODIED_JOURNAL_APPEND/);
  assert.deepEqual(g.calls,["publish:1","readback:1","commit:1","publish:2"]);
  const bytes=await readFile(join(g.d,"peos-e2e-12-1.jsonl"));
  assert.equal(inspectJournal(bytes,x).nextSeq,2);assert.equal(g.getHead().nextSeq,1);
 }finally{await k.close()}
});
test("cabeça concorrente não permite avançar ou publicar outro checkpoint",async t=>{
 const f=await fixture(t),j=await openCustodiedJournal(f.d,x,f.options);
 try{
  f.setHead({...f.getHead(),manifestSha256:"0".repeat(64)});
  await assert.rejects(j.append(intent),/HOLD_CUSTODIED_JOURNAL_APPEND/);
  assert.deepEqual(f.calls,["publish:1","readback:1","commit:1"]);
 }finally{await j.close()}
});
