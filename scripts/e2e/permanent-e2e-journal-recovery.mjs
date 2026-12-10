// Recuperação read-only em executor independente. Não retoma mutações nem
// exclui fixtures, não recebe chave de escrita B2. Requer autorização própria
// de recuperação, distinta da autorização E2E que pode ter expirado.
import {createHash} from "node:crypto";
import {validateCustodyHeadValue} from "./permanent-e2e-custody-head-protocol.mjs";
import {decryptJournalCheckpoint} from "./permanent-e2e-journal-envelope.mjs";
import {inspectJournal} from "./permanent-e2e-journal.mjs";
const need=v=>{if(!v)throw Error("REJECTED")};
const hash=b=>createHash("sha256").update(b).digest("hex");
const canonical=v=>JSON.stringify(v,(_,o)=>o&&typeof o==="object"&&!Array.isArray(o)?Object.fromEntries(Object.keys(o).sort().map(k=>[k,o[k]])):o);
export async function recoverIndependentJournal(x,{guard,readHead,readback,decrypt}={}){
 let restored;
 try{
  need([guard,readHead,readback,decrypt].every(f=>typeof f==="function"));
  const binding=Object.freeze({...x});
  validateCustodyHeadValue(binding,null);
  await guard();
  const head=structuredClone(await readHead(binding));
  validateCustodyHeadValue(binding,head);need(head!==null);
  await guard();
  const observed=await readback(binding,head.nextSeq,head.manifestSha256,structuredClone(head.reference));
  need(observed?.receipt?.result==="PASS_JOURNAL_B2_READBACK_CONTRACT_ONLY"&&observed.receipt.operationalAdmission==="NOT_ATTESTED"&&observed.receipt.liveExecutionAuthorized===false&&Buffer.isBuffer(observed.ciphertext)&&observed.ciphertext.length===head.reference.ciphertextSize&&hash(observed.ciphertext)===head.reference.ciphertextSha256);
  await guard();
  restored=await decryptJournalCheckpoint(observed.ciphertext,binding,head.manifestSha256,head.reference.ciphertextSha256,{decrypt});
  const state=inspectJournal(restored.journal,binding);
  need(restored.recovered.anchor.nextSeq===head.nextSeq&&state.nextSeq===head.nextSeq);
  // Confirmar novamente a cabeça depois da leitura/descriptografia.
  // Se o escritor avançou, não usar uma cópia possivelmente desatualizada.
  await guard();
  const after=await readHead(binding);validateCustodyHeadValue(binding,after);
  need(canonical(after)===canonical(head));
  await guard();
  return Object.freeze({
   result:"PASS_INDEPENDENT_JOURNAL_RECOVERY_CONTRACT_ONLY",
   operationalAdmission:"NOT_ATTESTED",liveExecutionAuthorized:false,cleanupAuthorized:false,
   manifestSha256:head.manifestSha256,anchor:restored.recovered.anchor,
   pendingFixtures:state.unresolved.length,auth0Pending:state.auth0Pending,
   // Dados internos para análise futura, nunca publicar em log.
   unresolved:structuredClone(state.unresolved),
   auth0:state.auth0Pending?structuredClone(state.state.auth0):null
  });
 }catch{throw Error("HOLD_INDEPENDENT_JOURNAL_RECOVERY")}
 finally{if(restored){restored.journal.fill(0);restored.manifest.fill(0)}}
}
