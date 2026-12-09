// Composição da reserva assinada com o escritor B2 de uso único.
// Não instala credenciais, serviço externo ou autorização live.
import {createSignedUploadReservationClient,validateCustodyHeadValue} from "./permanent-e2e-custody-head-protocol.mjs";
import {createJournalObjectWriter} from "./permanent-e2e-journal-b2-object.mjs";
import {journalObjectKey} from "./permanent-e2e-journal-b2.mjs";
const need=v=>{if(!v)throw Error("REJECTED")};
const canonical=v=>JSON.stringify(v,(_,o)=>o&&typeof o==="object"&&!Array.isArray(o)?Object.fromEntries(Object.keys(o).sort().map(k=>[k,o[k]])):o);
export function createSignedJournalWriter(binding,{guard,readHead,publicKey,expectedPublicKeySha256,transport,createWriterAdapters,clock=Date.now}={}){
 const x=Object.freeze({...binding});validateCustodyHeadValue(x,null);
 need([guard,readHead,transport,createWriterAdapters,clock].every(f=>typeof f==="function"));
 const reserve=createSignedUploadReservationClient(x,{publicKey,expectedPublicKeySha256,transport,clock});
 let busy=false,broken=false;
 return async(b,nextSeq,manifestSha256,envelope)=>{
  if(busy||broken)throw Error("HOLD_SIGNED_JOURNAL_WRITE");
  busy=true;
  try{
   need(canonical(b)===canonical(x));
   const key=journalObjectKey(x,nextSeq,manifestSha256);
   await guard();
   const previous=structuredClone(await readHead(x));validateCustodyHeadValue(x,previous);
   need(nextSeq===(previous?.nextSeq??0)+1);
   const adapters=await createWriterAdapters(x,nextSeq,manifestSha256);
   need(typeof adapters?.readScope==="function"&&typeof adapters.putObject==="function");
   const persistIntent=async intent=>{
    need(intent.key===key&&intent.manifestSha256===manifestSha256&&intent.ciphertextSha256===envelope.ciphertextSha256&&intent.ciphertextSize===envelope.ciphertextSize);
    const reservation={nextSeq,manifestSha256,key,ciphertextSha256:intent.ciphertextSha256,ciphertextSize:intent.ciphertextSize};
    await guard();need(canonical(await readHead(x))===canonical(previous));
    const receipt=await reserve(previous,reservation);
    need(receipt.result==="PASS_SIGNED_UPLOAD_RESERVATION_CONTRACT_ONLY"&&receipt.operationalAdmission==="NOT_ATTESTED"&&canonical(receipt.reservation)===canonical(reservation));
    await guard();need(canonical(await readHead(x))===canonical(previous));
    return Object.freeze({result:"PASS_JOURNAL_UPLOAD_INTENT_CONTRACT_ONLY",operationalAdmission:"NOT_ATTESTED",key,ciphertextSha256:reservation.ciphertextSha256});
   };
   const writer=createJournalObjectWriter({guard,readScope:adapters.readScope,putObject:adapters.putObject,persistIntent,clock});
   return await writer(x,nextSeq,manifestSha256,envelope);
  }catch{broken=true;throw Error("HOLD_SIGNED_JOURNAL_WRITE")}
  finally{busy=false}
 };
}
