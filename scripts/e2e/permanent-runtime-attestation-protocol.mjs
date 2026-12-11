// Protocolo sincronizado com #89 b1ecaada1390c119a20f245264566c021c6ff80c; sem servidor ou SQL.
import {createHmac,timingSafeEqual} from "node:crypto";
const project="prj_I7D83LpNZQRk3i2ljbeiCFNqTCkx";
export const route="/api/peos/runtime-attestation";
const keys=["PEOS_PREVIEW_BUILD_APPROVED_SHA","AGENCY_OPERATIONAL_APPROVED_SHA","AGENCY_RUNTIME_PROFILE","AGENCY_OPERATIONAL_API_ENABLED","AGENCY_OPERATIONAL_BRANCH_ID","AGENCY_OPERATIONAL_ENDPOINT_ID","AGENCY_DB_HOST","AGENCY_OPERATIONAL_DB_HOST","APP_BASE_URL","AGENCY_OPERATIONAL_AUTHORIZATION_ISSUED_AT","AGENCY_OPERATIONAL_LEASE_EXPIRES_AT"];
const hex=v=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
const sha=v=>typeof v==="string"&&/^[a-f0-9]{40}$/.test(v);
const deployment=v=>typeof v==="string"&&/^dpl_[A-Za-z0-9]+$/.test(v);
const hostname=v=>typeof v==="string"&&v.length<=253&&/^[a-z0-9-]+\.vercel\.app$/.test(v);
const seconds=v=>typeof v==="string"&&/^[1-9][0-9]{9}$/.test(v)&&Number.isSafeInteger(Number(v));
const fresh=(t,now)=>seconds(t)&&Number.isFinite(now)&&Math.abs(Math.floor(now/1000)-Number(t))<=30;
const exact=(o,k)=>o&&typeof o==="object"&&!Array.isArray(o)&&JSON.stringify(Object.keys(o).sort())===JSON.stringify([...k].sort());
const canonical=o=>JSON.stringify(Object.fromEntries(Object.keys(o).sort().map(k=>[k,o[k]])));
const mac=(key,purpose,value)=>createHmac("sha256",Buffer.from(key,"hex")).update("PEOS_RUNTIME_V1/"+purpose+"\n"+value).digest("hex");
const equal=(a,b)=>hex(a)&&hex(b)&&timingSafeEqual(Buffer.from(a,"hex"),Buffer.from(b,"hex"));
const identity=(d)=>d?.project===project&&deployment(d.deployment)&&sha(d.candidate)&&hostname(d.origin);
const challenge=(x,nonce,at)=>canonical({version:1,project:x.project,deployment:x.deployment,candidate:x.candidate,origin:x.origin,method:"POST",path:route,nonce,at});
export function signRuntimeChallenge(key,x,nonce,at){
 if(!hex(key)||!identity(x)||!hex(nonce)||!seconds(at))throw Error("CHALLENGE_REJECTED");
 return mac(key,"request",challenge(x,nonce,at));
}
export function verifyRuntimeAttestation(value,key,x,nonce,at,expectedBindings,expectedClientDigest,now=Date.now()){
 try{
  if(!hex(key)||!identity(x)||!hex(nonce)||!fresh(at,now)||!hex(expectedClientDigest)||!exact(expectedBindings,keys)||!exact(value,["payload","signature"]))throw Error();
  const p=value.payload;
  if(!exact(p,["version","project","deployment","candidate","origin","nonce","at","observedAt","buildBindings","auth0ClientIdSha256","runtimeBinding","operationalAdmission"])||p.version!==1||!Object.keys(x).every(k=>p[k]===x[k])||p.nonce!==nonce||p.at!==at||!fresh(p.observedAt,now)||Number(p.observedAt)<Number(at)-30||p.auth0ClientIdSha256!==expectedClientDigest||p.runtimeBinding!=="VALID_FORMAT_AND_POLICY_ONLY"||p.operationalAdmission!=="NOT_ATTESTED"||!exact(p.buildBindings,keys)||!keys.every(k=>typeof expectedBindings[k]==="string"&&p.buildBindings[k]===expectedBindings[k]))throw Error();
  if(!equal(value.signature,mac(key,"response",canonical({...p,buildBindings:canonical(p.buildBindings)}))))throw Error();
  return Object.freeze({result:"PASS_RUNTIME_CONFIGURATION_ATTESTATION_ONLY",operationalAdmission:"NOT_ATTESTED"});
 }catch{throw Error("HOLD_RUNTIME_ATTESTATION")}
}
