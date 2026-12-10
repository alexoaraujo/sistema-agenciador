// Proposta offline B2 para checkpoints do E2E permanente.
// Prefixo distinto dos backups históricos; nenhuma chave ou objeto provisionado.
// Os metadados devem vir de readback autenticado, não de input do operador.
import {createHash} from "node:crypto";
export const journalB2Scope=Object.freeze({
 bucket:"sistema-agenciador-backups",bucketId:"559262fbf4512aaeaa280611",
 prefix:"sistema-agenciador/e2e-journal/",region:"us-east-005",
 endpoint:"https://s3.us-east-005.backblazeb2.com",retentionDays:30
});
const need=v=>{if(!v)throw Error("REJECTED")};
const sha=v=>typeof v==="string"&&/^[a-f0-9]{40}$/.test(v);
const digest=v=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
const id=v=>Number.isSafeInteger(v)&&v>0;
const seq=v=>id(v)&&v<=64;
const exact=(o,keys)=>o&&typeof o==="object"&&!Array.isArray(o)&&JSON.stringify(Object.keys(o).sort())===JSON.stringify([...keys].sort());
const hash=b=>createHash("sha256").update(b).digest("hex");
const instant=v=>{
 if(typeof v!=="string")return NaN;
 const m=v.match(/^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d{1,3}))?Z$/);
 if(!m)return NaN;
 const t=Date.parse(v),fraction=(m[2]??"").padEnd(3,"0");
 return Number.isFinite(t)&&new Date(t).toISOString()===m[1]+"."+fraction+"Z"?t:NaN;
};
const version=v=>typeof v==="string"&&v.length>0&&v.length<=1024&&v!=="null"&&/^[A-Za-z0-9._~+=/-]+$/.test(v);
const common=["listBuckets","readBucketRetentions"];
const optional=["readBuckets","listFiles","readBucketEncryption"];
export function journalObjectKey(x,nextSeq,manifestSha256){
 try{
  need(exact(x,["controller","candidate","deployment","runId","attempt"])&&sha(x.controller)&&sha(x.candidate)&&typeof x.deployment==="string"&&/^dpl_[A-Za-z0-9]+$/.test(x.deployment)&&id(x.runId)&&id(x.attempt)&&seq(nextSeq)&&digest(manifestSha256));
  return journalB2Scope.prefix+x.controller+"/"+x.candidate+"/"+x.deployment+"/"+x.runId+"-"+x.attempt+"/"+String(nextSeq).padStart(2,"0")+"-"+manifestSha256+".age";
 }catch{throw Error("HOLD_JOURNAL_B2_OBJECT_KEY")}
}
export function verifyJournalB2KeyScope(mode,storageApi,bucket){
 try{
  need(mode==="write"||mode==="read");
  const s=journalB2Scope,a=storageApi?.allowed;
  need(storageApi?.s3ApiUrl===s.endpoint&&Array.isArray(a?.buckets)&&a.buckets.length===1&&a.buckets[0]?.id===s.bucketId&&a.buckets[0]?.name===s.bucket&&a.namePrefix===s.prefix);
  const required=[...common,...(mode==="write"?["writeFiles","writeFileRetentions"]:["readFiles","readFileRetentions"])];
  need(Array.isArray(a.capabilities)&&new Set(a.capabilities).size===a.capabilities.length&&required.every(v=>a.capabilities.includes(v))&&a.capabilities.every(v=>required.includes(v)||optional.includes(v)));
  const lock=bucket?.fileLockConfiguration;
  need(bucket?.bucketId===s.bucketId&&bucket.bucketName===s.bucket&&bucket.bucketType==="allPrivate"&&lock?.isClientAuthorizedToRead===true&&lock.value?.isFileLockEnabled===true);
  return Object.freeze({result:"PASS_JOURNAL_B2_SCOPE_CONTRACT_ONLY",mode,operationalAdmission:"NOT_ATTESTED"});
 }catch{throw Error("HOLD_JOURNAL_B2_KEY_SCOPE")}
}
// reference: cabeça mais recente recuperada independentemente. Não aceitar
// referência reconstruída do objeto baixado; a origem não é provada aqui.
// O hash verifica bytes cifrados, não prova que foram cifrados com age.
export function verifyJournalB2Readback(x,nextSeq,manifestSha256,reference,evidence,ciphertext,now){
 try{
  const key=journalObjectKey(x,nextSeq,manifestSha256);
  need(exact(reference,["key","versionId","manifestSha256","ciphertextSha256","ciphertextSize","writerIdSha256","writtenAt","retainUntil"])&&reference.key===key&&reference.manifestSha256===manifestSha256&&version(reference.versionId)&&digest(reference.ciphertextSha256)&&digest(reference.writerIdSha256)&&id(reference.ciphertextSize)&&reference.ciphertextSize<=262144);
  const start=instant(reference.writtenAt),until=instant(reference.retainUntil);
  need(Number.isFinite(now)&&Number.isFinite(start)&&Number.isFinite(until)&&start<=now&&until>now&&until-start>=journalB2Scope.retentionDays*86400000);
  need(exact(evidence,["key","readerIdSha256","metadata","retention"])&&evidence.key===key&&digest(evidence.readerIdSha256)&&evidence.readerIdSha256!==reference.writerIdSha256);
  need(evidence.metadata?.VersionId===reference.versionId&&evidence.metadata.ContentLength===reference.ciphertextSize&&evidence.retention?.Mode==="COMPLIANCE"&&instant(evidence.retention.RetainUntilDate)>=until);
  need(Buffer.isBuffer(ciphertext)&&ciphertext.length===reference.ciphertextSize&&hash(ciphertext)===reference.ciphertextSha256);
  return Object.freeze({result:"PASS_JOURNAL_B2_READBACK_CONTRACT_ONLY",operationalAdmission:"NOT_ATTESTED",liveExecutionAuthorized:false});
 }catch{throw Error("HOLD_JOURNAL_B2_READBACK")}
}
