// Protocolo de cabeça independente, Ed25519. Nenhum segredo do publicador
// deve estar no executor E2E. O transporte/armazenamento externo ainda precisa
// de instalação revisada. Assinatura não prova durabilidade do backend.
import {createHash,createPublicKey,randomBytes,sign,verify} from "node:crypto";
import {journalObjectKey} from "./permanent-e2e-journal-b2.mjs";
const need=v=>{if(!v)throw Error("REJECTED")};
const exact=(o,keys)=>o&&typeof o==="object"&&!Array.isArray(o)&&JSON.stringify(Object.keys(o).sort())===JSON.stringify([...keys].sort());
const digest=v=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
const hash=b=>createHash("sha256").update(b).digest("hex");
const canonical=v=>JSON.stringify(v,(_,o)=>o&&typeof o==="object"&&!Array.isArray(o)?Object.fromEntries(Object.keys(o).sort().map(k=>[k,o[k]])):o);
const time=v=>typeof v==="string"&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(Date.parse(v)).toISOString()===v.replace("Z",".000Z")?Date.parse(v):NaN;
const seq=v=>Number.isSafeInteger(v)&&v>=1&&v<=64;
const version=v=>typeof v==="string"&&v.length>0&&v.length<=1024&&v!=="null"&&!v.startsWith("-")&&/^[A-Za-z0-9._~+=/-]+$/.test(v);
function validateHead(x,h){
 if(h===null)return;
 need(exact(h,["nextSeq","manifestSha256","reference"])&&seq(h.nextSeq)&&digest(h.manifestSha256));
 const r=h.reference;
 need(exact(r,["key","versionId","manifestSha256","ciphertextSha256","ciphertextSize","writerIdSha256","writtenAt","retainUntil"])&&r.key===journalObjectKey(x,h.nextSeq,h.manifestSha256)&&r.manifestSha256===h.manifestSha256&&version(r.versionId)&&digest(r.ciphertextSha256)&&digest(r.writerIdSha256)&&Number.isSafeInteger(r.ciphertextSize)&&r.ciphertextSize>32&&r.ciphertextSize<=262144&&time(r.retainUntil)-time(r.writtenAt)>=30*86400000);
}
function validateRequest(q,now){
 need(exact(q,["version","purpose","binding","operation","nonce","issuedAt","previous","candidate"])&&q.version===1&&q.purpose==="permanent-e2e-custody-head"&&digest(q.nonce)&&Number.isSafeInteger(q.issuedAt)&&Number.isFinite(now)&&Math.abs(now-q.issuedAt)<=30000);
 journalObjectKey(q.binding,1,"0".repeat(64));
 validateHead(q.binding,q.previous);
 if(q.operation==="reserve"){validateUploadReservation(q.binding,q.previous,q.candidate);return}
 validateHead(q.binding,q.candidate);
 if(q.operation==="read")need(q.previous===null&&q.candidate===null);
 else{
  need(q.operation==="cas"&&q.candidate!==null&&q.candidate.nextSeq===(q.previous?.nextSeq??0)+1);
  if(q.previous)need(q.previous.manifestSha256!==q.candidate.manifestSha256);
 }
}
function signedBytes(payload){return Buffer.from("PEOS_CUSTODY_HEAD_V1\n"+canonical(payload))}
export function signCustodyHeadResponse(request,head,privateKey,now=Date.now()){
 try{
  validateRequest(request,now);need(request.operation!=="reserve");validateHead(request.binding,head);
  need(privateKey?.type==="private"&&privateKey.asymmetricKeyType==="ed25519");
  if(request.operation==="cas")need(canonical(head)===canonical(request.candidate));
  const payload={version:1,requestSha256:hash(canonical(request)),observedAt:now,head,operationalAdmission:"NOT_ATTESTED"};
  return {payload,signature:sign(null,signedBytes(payload),privateKey).toString("hex")};
 }catch{throw Error("HOLD_CUSTODY_HEAD_SIGN")}
}
// O chamador deve obter a chave pública e o fingerprint de fonte independente
// e instalar transporte autenticado. Nenhum callback equivale a prova real.
export function createSignedCustodyHeadClient(x,{publicKey,expectedPublicKeySha256,transport,clock=Date.now}={}){
 let busy=false,failed=false,last;
 try{
  journalObjectKey(x,1,"0".repeat(64));
  need(publicKey?.type!=="private");
  const key=publicKey?.type==="public"?publicKey:createPublicKey(publicKey);
  need(key.asymmetricKeyType==="ed25519"&&digest(expectedPublicKeySha256)&&hash(key.export({type:"spki",format:"der"}))===expectedPublicKeySha256&&typeof transport==="function");
  const binding=Object.freeze({...x});
  const invoke=async(operation,previous,candidate)=>{
   if(busy||failed)throw Error("HOLD_SIGNED_CUSTODY_HEAD");
   busy=true;
   try{
    const issuedAt=clock(),request={version:1,purpose:"permanent-e2e-custody-head",binding,operation,nonce:randomBytes(32).toString("hex"),issuedAt,previous:structuredClone(previous),candidate:structuredClone(candidate)};
    validateRequest(request,issuedAt);
    const requestSha256=hash(canonical(request));
    const r=await transport(structuredClone(request)),end=clock(),p=r?.payload;
    need(exact(r,["payload","signature"])&&exact(p,["version","requestSha256","observedAt","head","operationalAdmission"])&&p.version===1&&p.requestSha256===requestSha256&&p.operationalAdmission==="NOT_ATTESTED"&&Number.isSafeInteger(p.observedAt)&&p.observedAt>=issuedAt-30000&&p.observedAt<=end+30000&&end>=issuedAt&&end-issuedAt<=30000&&typeof r.signature==="string"&&/^[a-f0-9]{128}$/.test(r.signature));
    need(verify(null,signedBytes(p),key,Buffer.from(r.signature,"hex")));
    validateHead(binding,p.head);
    if(p.head!==null)need(time(p.head.reference.writtenAt)<=end&&time(p.head.reference.retainUntil)>end);
    if(operation==="cas")need(canonical(p.head)===canonical(request.candidate)&&last!==undefined&&canonical(last)===canonical(previous));
    else if(last!==undefined)need(canonical(p.head)===canonical(last));
    last=structuredClone(p.head);
    return structuredClone(last);
   }catch{failed=true;throw Error("HOLD_SIGNED_CUSTODY_HEAD")}
   finally{busy=false}
  };
  const checkBinding=b=>need(canonical(b)===canonical(binding));
  return Object.freeze({
   readHead:async b=>{checkBinding(b);return invoke("read",null,null)},
   commitHead:async(b,previous,candidate)=>{
    checkBinding(b);
    if(last===undefined||canonical(last)!==canonical(previous))throw Error("HOLD_SIGNED_CUSTODY_HEAD");
    const head=await invoke("cas",previous,candidate);
    return Object.freeze({result:"PASS_CUSTODY_HEAD_CAS_CONTRACT_ONLY",operationalAdmission:"NOT_ATTESTED",head});
   }
  });
 }catch{throw Error("HOLD_SIGNED_CUSTODY_HEAD_CONFIG")}
}

// Reutilizado pelo publicador antes de qualquer acesso ao armazenamento.
export function validateCustodyHeadRequest(request,now=Date.now()){
 try{validateRequest(request,now);return true}
 catch{throw Error("HOLD_CUSTODY_HEAD_REQUEST")}
}
export function validateCustodyHeadValue(binding,head){
 try{journalObjectKey(binding,1,"0".repeat(64));validateHead(binding,head);return true}
 catch{throw Error("HOLD_CUSTODY_HEAD_VALUE")}
}

export function validateUploadReservation(binding,previous,r){
 validateHead(binding,previous);
 need(exact(r,["nextSeq","manifestSha256","key","ciphertextSha256","ciphertextSize"])&&seq(r.nextSeq)&&r.nextSeq===(previous?.nextSeq??0)+1&&digest(r.manifestSha256)&&digest(r.ciphertextSha256)&&Number.isSafeInteger(r.ciphertextSize)&&r.ciphertextSize>32&&r.ciphertextSize<=262144&&r.key===journalObjectKey(binding,r.nextSeq,r.manifestSha256)&&(!previous||previous.manifestSha256!==r.manifestSha256));
}
export function signUploadReservation(request,reservation,privateKey,now=Date.now()){
 try{
  validateRequest(request,now);need(request.operation==="reserve"&&canonical(request.candidate)===canonical(reservation)&&privateKey?.type==="private"&&privateKey.asymmetricKeyType==="ed25519");
  const payload={version:1,requestSha256:hash(canonical(request)),observedAt:now,reservation:structuredClone(reservation),operationalAdmission:"NOT_ATTESTED"};
  return {payload,signature:sign(null,Buffer.from("PEOS_CUSTODY_RESERVATION_V1\n"+canonical(payload)),privateKey).toString("hex")};
 }catch{throw Error("HOLD_CUSTODY_RESERVATION_SIGN")}
}
export function createSignedUploadReservationClient(binding,{publicKey,expectedPublicKeySha256,transport,clock=Date.now}={}){
 let busy=false,failed=false;
 try{
  const b=Object.freeze({...binding});journalObjectKey(b,1,"0".repeat(64));need(publicKey?.type!=="private");
  const key=publicKey?.type==="public"?publicKey:createPublicKey(publicKey);
  need(key.asymmetricKeyType==="ed25519"&&digest(expectedPublicKeySha256)&&hash(key.export({type:"spki",format:"der"}))===expectedPublicKeySha256&&typeof transport==="function");
  return async(previous,reservation)=>{
   if(busy||failed)throw Error("HOLD_SIGNED_UPLOAD_RESERVATION");busy=true;
   try{
    const issuedAt=clock(),q={version:1,purpose:"permanent-e2e-custody-head",binding:b,operation:"reserve",nonce:randomBytes(32).toString("hex"),issuedAt,previous:structuredClone(previous),candidate:structuredClone(reservation)};
    validateRequest(q,issuedAt);
    const r=await transport(structuredClone(q)),end=clock(),p=r?.payload;
    need(exact(r,["payload","signature"])&&exact(p,["version","requestSha256","observedAt","reservation","operationalAdmission"])&&p.version===1&&p.requestSha256===hash(canonical(q))&&p.operationalAdmission==="NOT_ATTESTED"&&canonical(p.reservation)===canonical(q.candidate)&&Number.isSafeInteger(p.observedAt)&&p.observedAt>=issuedAt-30000&&p.observedAt<=end+30000&&end>=issuedAt&&end-issuedAt<=30000&&typeof r.signature==="string"&&/^[a-f0-9]{128}$/.test(r.signature));
    need(verify(null,Buffer.from("PEOS_CUSTODY_RESERVATION_V1\n"+canonical(p)),key,Buffer.from(r.signature,"hex")));
    return Object.freeze({result:"PASS_SIGNED_UPLOAD_RESERVATION_CONTRACT_ONLY",operationalAdmission:"NOT_ATTESTED",reservation:structuredClone(p.reservation)});
   }catch{failed=true;throw Error("HOLD_SIGNED_UPLOAD_RESERVATION")}finally{busy=false}
  };
 }catch{throw Error("HOLD_SIGNED_UPLOAD_RESERVATION_CONFIG")}
}
