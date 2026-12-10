// Orquestração de transporte B2 por versão. Adaptadores injetados para testes;
// o executor protegido deverá fixar AWS CLI auditado, guard e custódia externa.
// Sem CLI, subprocesso ou chamada de rede neste componente.
import {createHash} from "node:crypto";
import {journalB2Scope as s,journalObjectKey,verifyJournalB2Readback} from "./permanent-e2e-journal-b2.mjs";
const need=v=>{if(!v)throw Error("REJECTED")};
const hash=(b,algorithm="sha256",encoding="hex")=>createHash(algorithm).update(b).digest(encoding);
const digest=v=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
const version=v=>typeof v==="string"&&v.length>0&&v.length<=1024&&v!=="null"&&/^[A-Za-z0-9._~+=/-]+$/.test(v);
const ageHeader=Buffer.from("age-encryption.org/v1\n");
const iso=v=>new Date(Math.floor(v/1000)*1000).toISOString().replace(".000Z","Z");
function scopeReceipt(r,mode){
 need(r?.result==="PASS_JOURNAL_B2_AUTHENTICATED_SCOPE_ONLY"&&r.mode===mode&&digest(r.keyIdSha256)&&r.operationalAdmission==="NOT_ATTESTED"&&r.liveExecutionAuthorized===false);
 return r.keyIdSha256;
}
function normalizeRetention(v){
 need(typeof v==="string");
 const m=v.match(/^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d{1,3}))?(?:Z|\+00:00)$/);
 need(m);
 const t=Date.parse(v),fraction=(m[2]??"").padEnd(3,"0");
 const normalized=m[1]+"."+fraction+"Z";
 need(Number.isFinite(t)&&new Date(t).toISOString()===normalized);
 return normalized;
}
function encryptedBytes(envelope,manifestSha256){
 need(envelope?.manifestSha256===manifestSha256&&envelope.operationalAdmission==="NOT_ATTESTED"&&envelope.liveExecutionAuthorized===false&&Buffer.isBuffer(envelope.ciphertext));
 const bytes=Buffer.from(envelope.ciphertext);
 need(bytes.length>32&&bytes.length<=262144&&bytes.subarray(0,ageHeader.length).equals(ageHeader)&&bytes.length===envelope.ciphertextSize&&hash(bytes)===envelope.ciphertextSha256);
 return bytes;
}
// Uma instância representa UMA tentativa. A intenção precisa ser persistida
// externamente ANTES do PUT, com exclusividade de chave/run/checkpoint.
// Perda de resposta ou confirmação ambígua => HOLD, nunca repetir PUT.
export function createJournalObjectWriter({guard,readScope,persistIntent,putObject,clock=Date.now}={}){
 need([guard,readScope,persistIntent,putObject,clock].every(v=>typeof v==="function"));
 let used=false;
 return async (x,nextSeq,manifestSha256,envelope)=>{
  if(used)throw Error("HOLD_JOURNAL_B2_UPLOAD");
  used=true;
  try{
   const key=journalObjectKey(x,nextSeq,manifestSha256),bytes=encryptedBytes(envelope,manifestSha256);
   await guard();
   const writerIdSha256=scopeReceipt(await readScope("write"),"write");
   await guard();
   const now=clock();need(Number.isFinite(now));
   const writtenAt=iso(now),retainUntil=iso(Math.floor(now/1000)*1000+s.retentionDays*86400000+60000);
   const intent=Object.freeze({key,manifestSha256,ciphertextSha256:hash(bytes),ciphertextSize:bytes.length,writerIdSha256,writtenAt,retainUntil});
   const persisted=await persistIntent(intent);
   need(persisted?.result==="PASS_JOURNAL_UPLOAD_INTENT_CONTRACT_ONLY"&&persisted.key===key&&persisted.ciphertextSha256===intent.ciphertextSha256&&persisted.operationalAdmission==="NOT_ATTESTED");
   await guard();
   need(scopeReceipt(await readScope("write"),"write")===writerIdSha256);
   await guard();
   const args=Object.freeze({bucket:s.bucket,key,contentMD5:hash(bytes,"md5","base64"),objectLockMode:"COMPLIANCE",objectLockRetainUntilDate:retainUntil});
   let response;
   try{response=await putObject(args,Buffer.from(bytes))}
   finally{await guard()}
   need(version(response?.VersionId));
   return Object.freeze({...intent,versionId:response.VersionId});
  }catch{throw Error("HOLD_JOURNAL_B2_UPLOAD")}
 };
}
// A referência deve vir de cabeça externa autenticada. Não aceita latest
// implícito, lista por prefixo ou versão retornada pelo próprio GET.
export async function readJournalObject(x,nextSeq,manifestSha256,reference,{guard,readScope,getObject,getRetention,clock=Date.now}={}){
 try{
  need([guard,readScope,getObject,getRetention,clock].every(v=>typeof v==="function"));
  const key=journalObjectKey(x,nextSeq,manifestSha256);
  const ref=Object.freeze({...reference});
  need(ref.key===key&&ref.manifestSha256===manifestSha256&&version(ref.versionId)&&digest(ref.writerIdSha256)&&digest(ref.ciphertextSha256)&&Number.isSafeInteger(ref.ciphertextSize)&&ref.ciphertextSize>32&&ref.ciphertextSize<=262144);
  await guard();
  const readerIdSha256=scopeReceipt(await readScope("read"),"read");
  need(readerIdSha256!==ref.writerIdSha256);
  const args=Object.freeze({bucket:s.bucket,key,versionId:ref.versionId});
  await guard();const object=await getObject(args);
  need(Buffer.isBuffer(object?.ciphertext)&&object.ciphertext.length===ref.ciphertextSize&&hash(object.ciphertext)===ref.ciphertextSha256&&object.metadata?.VersionId===ref.versionId&&object.metadata.ContentLength===ref.ciphertextSize);
  await guard();const ret=await getRetention(args);
  await guard();need(scopeReceipt(await readScope("read"),"read")===readerIdSha256);await guard();
  const ciphertext=Buffer.from(object.ciphertext);
  const evidence={key,readerIdSha256,metadata:object.metadata,retention:{Mode:ret?.Retention?.Mode,RetainUntilDate:normalizeRetention(ret?.Retention?.RetainUntilDate)}};
  const receipt=verifyJournalB2Readback(x,nextSeq,manifestSha256,ref,evidence,ciphertext,clock());
  return Object.freeze({receipt,ciphertext});
 }catch{throw Error("HOLD_JOURNAL_B2_OBJECT_READ")}
}
