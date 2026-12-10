// Núcleo do publicador independente. Sem listener HTTP ou provisionamento.
// authorize e verifyCandidate devem ser adaptadores fixos do serviço externo,
// não callbacks vindos da requisição. Nunca entregar chave privada ao cliente.
import {createHash} from "node:crypto";
import {validateCustodyHeadRequest,signCustodyHeadResponse,signUploadReservation} from "./permanent-e2e-custody-head-protocol.mjs";
const need=v=>{if(!v)throw Error("REJECTED")};
const canonical=v=>JSON.stringify(v,(_,o)=>o&&typeof o==="object"&&!Array.isArray(o)?Object.fromEntries(Object.keys(o).sort().map(k=>[k,o[k]])):o);
const hash=b=>createHash("sha256").update(b).digest("hex");
export function createCustodyHeadPublisher({ledger,privateKey,authorize,verifyCandidate,clock=Date.now}={}){
 try{
  need(typeof ledger?.read==="function"&&typeof ledger.compareAndSet==="function"&&typeof ledger.reserveUpload==="function"&&privateKey?.type==="private"&&privateKey.asymmetricKeyType==="ed25519"&&[authorize,verifyCandidate,clock].every(f=>typeof f==="function"));
  return async(request,principal)=>{
   try{
    const q=structuredClone(request);
    validateCustodyHeadRequest(q,clock());
    const guard=async()=>{
     validateCustodyHeadRequest(q,clock());
     const r=await authorize(principal,structuredClone(q));
     need(r?.result==="PASS_CUSTODY_PUBLISHER_AUTHORIZATION_CONTRACT_ONLY"&&r.operationalAdmission==="NOT_ATTESTED"&&r.requestSha256===hash(canonical(q)));
     validateCustodyHeadRequest(q,clock());
    };
    await guard();
    let head=ledger.read(q.binding);
    if(q.operation==="reserve"){
     need(canonical(head)===canonical(q.previous));
     const reserved=ledger.reserveUpload(q.binding,q.previous,q.candidate);
     need(reserved?.result==="PASS_UPLOAD_RESERVATION_CONTRACT_ONLY"&&reserved.operationalAdmission==="NOT_ATTESTED"&&canonical(reserved.reservation)===canonical(q.candidate));
     await guard();need(canonical(ledger.read(q.binding))===canonical(head));
     return signUploadReservation(q,reserved.reservation,privateKey,clock());
    }
    if(q.operation==="cas"){
     need(canonical(head)===canonical(q.previous));
     // A verificação independente deve recuperar a versão explícita do B2,
     // não apenas confiar nos hashes enviados pelo escritor.
     const r=await verifyCandidate(structuredClone(q.binding),structuredClone(q.candidate),structuredClone(principal),structuredClone(q));
     need(r?.receipt?.result==="PASS_JOURNAL_B2_READBACK_CONTRACT_ONLY"&&r.receipt.operationalAdmission==="NOT_ATTESTED"&&r.receipt.liveExecutionAuthorized===false&&Buffer.isBuffer(r.ciphertext)&&r.ciphertext.length===q.candidate.reference.ciphertextSize&&hash(r.ciphertext)===q.candidate.reference.ciphertextSha256);
     await guard();
     head=ledger.compareAndSet(q.binding,q.previous,q.candidate);
     need(canonical(head)===canonical(q.candidate));
    }
    await guard();
    need(canonical(ledger.read(q.binding))===canonical(head));
    // Se a resposta for perdida após commit, o registro permanece; não
    // retentar CAS automaticamente nem assinar uma cabeça anterior.
    return signCustodyHeadResponse(q,head,privateKey,clock());
   }catch{throw Error("HOLD_CUSTODY_HEAD_PUBLISHER")}
  };
 }catch{throw Error("HOLD_CUSTODY_HEAD_PUBLISHER_CONFIG")}
}
