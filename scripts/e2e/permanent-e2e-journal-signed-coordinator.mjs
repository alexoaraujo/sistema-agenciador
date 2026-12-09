// Composição única da cadeia assinada. O executor deve fornecer configuração
// autorizada independentemente e adaptadores fixos. Não constitui gate live.
import {createSignedCustodyHeadClient} from "./permanent-e2e-custody-head-protocol.mjs";
import {createCustodyHttpTransport} from "./permanent-e2e-custody-http.mjs";
import {createSignedJournalWriter} from "./permanent-e2e-journal-signed-writer.mjs";
import {readJournalObject} from "./permanent-e2e-journal-b2-object.mjs";
import {openCustodiedJournal} from "./permanent-e2e-journal-coordinator.mjs";
import {journalObjectKey} from "./permanent-e2e-journal-b2.mjs";
const need=v=>{if(!v)throw Error("REJECTED")};
export async function openSignedCustodiedJournal(directory,binding,{guard,origin,expectedOriginSha256,publicKey,expectedPublicKeySha256,getIdentityToken,createWriterAdapters,createReaderAdapters,recipient,expectedRecipientSha256,encrypt,fetcher=fetch,clock=Date.now}={}){
 try{
  const x=Object.freeze({...binding});
  journalObjectKey(x,1,"0".repeat(64));
  need([guard,getIdentityToken,createWriterAdapters,createReaderAdapters,encrypt,fetcher,clock].every(f=>typeof f==="function"));
  const transport=createCustodyHttpTransport({origin,expectedOriginSha256,getIdentityToken,fetcher,clock});
  const signed={publicKey,expectedPublicKeySha256,transport,clock};
  const {readHead,commitHead}=createSignedCustodyHeadClient(x,signed);
  const publish=createSignedJournalWriter(x,{...signed,guard,readHead,createWriterAdapters});
  const readback=async(b,seq,manifest,reference)=>{
   await guard();
   const adapters=await createReaderAdapters(b,seq,manifest);
   need(typeof adapters?.readScope==="function"&&typeof adapters.getObject==="function"&&typeof adapters.getRetention==="function");
   return readJournalObject(b,seq,manifest,reference,{guard,clock,readScope:adapters.readScope,getObject:adapters.getObject,getRetention:adapters.getRetention});
  };
  return await openCustodiedJournal(directory,x,{guard,readHead,commitHead,publish,readback,recipient,expectedRecipientSha256,encrypt});
 }catch{throw Error("HOLD_SIGNED_CUSTODIED_JOURNAL")}
}
