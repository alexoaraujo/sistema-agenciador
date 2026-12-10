// Coordena checkpoints antes de liberar uma intenção de operação.
// A cabeça externa e a confirmação CAS precisam vir de um publicador
// independente autenticado; adaptadores injetados não constituem prova real.
// O processo escritor não recebe a identidade de descriptografia.
import {createHash} from "node:crypto";
import {openLocalJournal,inspectJournal} from "./permanent-e2e-journal.mjs";
import {buildJournalCheckpoint} from "./permanent-e2e-journal-custody.mjs";
import {encryptJournalCheckpoint} from "./permanent-e2e-journal-envelope.mjs";
import {journalObjectKey} from "./permanent-e2e-journal-b2.mjs";
const need=v=>{if(!v)throw Error("REJECTED")};
const hash=b=>createHash("sha256").update(b).digest("hex");
const canonical=v=>JSON.stringify(v,(_,o)=>o&&typeof o==="object"&&!Array.isArray(o)?Object.fromEntries(Object.keys(o).sort().map(k=>[k,o[k]])):o);
const exact=(o,keys)=>o&&typeof o==="object"&&!Array.isArray(o)&&Object.keys(o).sort().join(",")===[...keys].sort().join(",");
const digest=v=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
function same(a,b){return canonical(a)===canonical(b)}
export async function openCustodiedJournal(directory,x,{guard,readHead,commitHead,publish,readback,recipient,expectedRecipientSha256,encrypt}={}){
 let journal,head=null,previous=null,busy=false,broken=false,closed=false;
 try{
  need([guard,readHead,commitHead,publish,readback,encrypt].every(f=>typeof f==="function"));
  await guard();need(await readHead(x)===null);
  journal=await openLocalJournal(directory,x);
  const checkpoint=async()=>{
   await guard();need(same(await readHead(x),head));
   const bytes=journal.snapshotBytes(),state=inspectJournal(bytes,x);
   const built=buildJournalCheckpoint(bytes,x,previous);
   const envelope=await encryptJournalCheckpoint(built.manifestBytes,bytes,x,built.manifestSha256,{recipient,expectedRecipientSha256,encrypt});
   await guard();
   const reference=await publish(x,state.nextSeq,built.manifestSha256,envelope);
   need(exact(reference,["key","versionId","manifestSha256","ciphertextSha256","ciphertextSize","writerIdSha256","writtenAt","retainUntil"])&&reference.key===journalObjectKey(x,state.nextSeq,built.manifestSha256)&&reference.manifestSha256===built.manifestSha256&&reference.ciphertextSha256===envelope.ciphertextSha256&&reference.ciphertextSize===envelope.ciphertextSize&&digest(reference.writerIdSha256)&&typeof reference.versionId==="string"&&reference.versionId.length>0&&reference.versionId!=="null");
   const candidate=Object.freeze({nextSeq:state.nextSeq,manifestSha256:built.manifestSha256,reference:Object.freeze({...reference})});
   await guard();
   const observed=await readback(x,state.nextSeq,built.manifestSha256,candidate.reference);
   need(observed?.receipt?.result==="PASS_JOURNAL_B2_READBACK_CONTRACT_ONLY"&&observed.receipt.operationalAdmission==="NOT_ATTESTED"&&observed.receipt.liveExecutionAuthorized===false&&Buffer.isBuffer(observed.ciphertext)&&observed.ciphertext.length===envelope.ciphertextSize&&hash(observed.ciphertext)===envelope.ciphertextSha256);
   await guard();need(same(await readHead(x),head));
   const committed=await commitHead(x,head,candidate);
   need(committed?.result==="PASS_CUSTODY_HEAD_CAS_CONTRACT_ONLY"&&committed.operationalAdmission==="NOT_ATTESTED"&&same(committed.head,candidate));
   await guard();need(same(await readHead(x),candidate));
   head=candidate;
   previous={manifestBytes:built.manifestBytes,journalBytes:bytes,expectedManifestSha256:built.manifestSha256};
   return Object.freeze({result:"PASS_CUSTODIED_JOURNAL_CONTRACT_ONLY",operationalAdmission:"NOT_ATTESTED",liveExecutionAuthorized:false,nextSeq:head.nextSeq,manifestSha256:head.manifestSha256});
  };
  await checkpoint(); // gênese antes de aceitar qualquer evento
  return Object.freeze({
   append:async event=>{
    if(busy||broken||closed)throw Error("HOLD_CUSTODIED_JOURNAL_APPEND");
    busy=true;
    try{await guard();need(same(await readHead(x),head));await journal.append(event);return await checkpoint()}
    catch{broken=true;throw Error("HOLD_CUSTODIED_JOURNAL_APPEND")}
    finally{busy=false}
   },
   close:async()=>{need(!closed&&!busy);closed=true;await journal.close();if(previous)previous.journalBytes.fill(0)}
  });
 }catch{if(journal)try{await journal.close()}catch{}throw Error("HOLD_CUSTODIED_JOURNAL_OPEN")}
}
