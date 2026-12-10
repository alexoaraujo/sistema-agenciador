import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {journalB2Scope as s,journalObjectKey} from "../scripts/e2e/permanent-e2e-journal-b2.mjs";
import {createJournalObjectWriter,readJournalObject} from "../scripts/e2e/permanent-e2e-journal-b2-object.mjs";
const x={controller:"a".repeat(40),candidate:"b".repeat(40),deployment:"dpl_synthetic",runId:12,attempt:1};
const manifest="c".repeat(64),seq=3,key=journalObjectKey(x,seq,manifest),now=Date.parse("2026-12-09T18:20:00Z");
const hash=b=>createHash("sha256").update(b).digest("hex");
// Transporte simulado, não ciphertext age válido.
const bytes=Buffer.concat([Buffer.from("age-encryption.org/v1\n"),Buffer.alloc(64,7)]);
const envelope={ciphertext:bytes,ciphertextSha256:hash(bytes),ciphertextSize:bytes.length,manifestSha256:manifest,operationalAdmission:"NOT_ATTESTED",liveExecutionAuthorized:false};
function fixture(){
 const calls=[];let stored,ref;
 const scope=mode=>({result:"PASS_JOURNAL_B2_AUTHENTICATED_SCOPE_ONLY",mode,keyIdSha256:(mode==="write"?"d":"e").repeat(64),operationalAdmission:"NOT_ATTESTED",liveExecutionAuthorized:false});
 const guard=async()=>{calls.push("guard")},readScope=async mode=>{calls.push("scope:"+mode);return scope(mode)};
 const writer={guard,readScope,clock:()=>now,persistIntent:async intent=>{
  calls.push("intent");ref=intent;return {result:"PASS_JOURNAL_UPLOAD_INTENT_CONTRACT_ONLY",key:intent.key,ciphertextSha256:intent.ciphertextSha256,operationalAdmission:"NOT_ATTESTED"};
 },putObject:async(args,b)=>{
  calls.push("put");assert.deepEqual(args,{bucket:s.bucket,key,contentMD5:createHash("md5").update(bytes).digest("base64"),objectLockMode:"COMPLIANCE",objectLockRetainUntilDate:ref.retainUntil});
  assert.deepEqual(b,bytes);stored=Buffer.from(b);return {VersionId:"version-1"};
 }};
 const reader={guard,readScope,clock:()=>now,getObject:async args=>{
  calls.push("get");assert.deepEqual(args,{bucket:s.bucket,key,versionId:"version-1"});
  return {metadata:{VersionId:"version-1",ContentLength:stored.length},ciphertext:Buffer.from(stored)};
 },getRetention:async args=>{
  calls.push("retention");assert.deepEqual(args,{bucket:s.bucket,key,versionId:"version-1"});
  return {Retention:{Mode:"COMPLIANCE",RetainUntilDate:ref.retainUntil.replace("Z",".538Z")}};
 }};
 return {writer,reader,calls,scope};
}
test("upload versionado após intenção e readback independente",async()=>{
 const f=fixture(),upload=createJournalObjectWriter(f.writer),ref=await upload(x,seq,manifest,envelope);
 assert.equal(ref.versionId,"version-1");
 assert.ok(f.calls.indexOf("intent")<f.calls.indexOf("put"));
 assert.equal(f.calls.filter(v=>v==="scope:write").length,2);
 assert.ok(Date.parse(ref.retainUntil)-Date.parse(ref.writtenAt)>=30*86400000);
 const result=await readJournalObject(x,seq,manifest,ref,f.reader);
 assert.equal(result.receipt.result,"PASS_JOURNAL_B2_READBACK_CONTRACT_ONLY");
 assert.equal(result.receipt.liveExecutionAuthorized,false);assert.deepEqual(result.ciphertext,bytes);
 await assert.rejects(upload(x,seq,manifest,envelope),/HOLD_JOURNAL_B2_UPLOAD/);
 assert.equal(f.calls.filter(v=>v==="put").length,1);
});
test("intenção ausente, escopo alterado ou ciphertext inválido bloqueiam PUT",async()=>{
 for(const change of ["intent","scope","cipher"]){
  const f=fixture();let input=envelope;
  if(change==="intent")f.writer.persistIntent=async()=>({result:"HOLD"});
  if(change==="scope"){let n=0;f.writer.readScope=async()=>({...f.scope("write"),keyIdSha256:(++n===1?"d":"f").repeat(64)})}
  if(change==="cipher")input={...envelope,ciphertextSha256:"0".repeat(64)};
  await assert.rejects(createJournalObjectWriter(f.writer)(x,seq,manifest,input),/HOLD_JOURNAL_B2_UPLOAD/);
  assert.ok(!f.calls.includes("put"));
 }
});
test("perda de resposta e versão ausente não permitem repetir upload",async()=>{
 for(const response of [()=>{throw Error("synthetic transport loss")},()=>({VersionId:"null"})]){
  const f=fixture();let sent=0;f.writer.putObject=async()=>{sent++;return response()};
  const upload=createJournalObjectWriter(f.writer);
  await assert.rejects(upload(x,seq,manifest,envelope),/HOLD_JOURNAL_B2_UPLOAD/);
  await assert.rejects(upload(x,seq,manifest,envelope),/HOLD_JOURNAL_B2_UPLOAD/);
  assert.equal(sent,1);
 }
});
test("readback falha com credencial reutilizada, versão, digest ou retenção divergentes",async()=>{
 for(const change of ["reuse","version","digest","mode","short","expired"]){
  const f=fixture(),ref=await createJournalObjectWriter(f.writer)(x,seq,manifest,envelope);
  if(change==="reuse")f.reader.readScope=async()=>({...f.scope("read"),keyIdSha256:ref.writerIdSha256});
  if(change==="version"){const get=f.reader.getObject;f.reader.getObject=async a=>{const r=await get(a);return {...r,metadata:{...r.metadata,VersionId:"other"}}}}
  if(change==="digest"){const get=f.reader.getObject;f.reader.getObject=async a=>{const r=await get(a);r.ciphertext[0]^=1;return r}}
  if(change==="mode")f.reader.getRetention=async()=>({Retention:{Mode:"GOVERNANCE",RetainUntilDate:ref.retainUntil}});
  if(change==="short")f.reader.getRetention=async()=>({Retention:{Mode:"COMPLIANCE",RetainUntilDate:new Date(Date.parse(ref.retainUntil)-1).toISOString()}});
  if(change==="expired")f.reader.clock=()=>Date.parse(ref.retainUntil);
  await assert.rejects(readJournalObject(x,seq,manifest,ref,f.reader),/HOLD_JOURNAL_B2_OBJECT_READ/);
  if(change==="reuse")assert.ok(!f.calls.includes("get"));
 }
});
