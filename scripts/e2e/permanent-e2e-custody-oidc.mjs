// Verificador de identidade GitHub OIDC, sem aceitar issuer/JWKS do token.
// Autorização administrativa do run e dos bindings permanece separada.
import {createPublicKey,createHash,verify} from "node:crypto";
import {e2eScope as s} from "./permanent-e2e-contract.mjs";
import {validateCustodyHeadRequest} from "./permanent-e2e-custody-head-protocol.mjs";
import {custodyRequestAudience} from "./permanent-e2e-custody-http.mjs";
const ISSUER="https://token.actions.githubusercontent.com",JWKS=ISSUER+"/.well-known/jwks";
const need=v=>{if(!v)throw Error("REJECTED")};
const id=v=>typeof v==="string"&&/^[1-9][0-9]{0,19}$/.test(v);
const canonical=v=>JSON.stringify(v,(_,o)=>o&&typeof o==="object"&&!Array.isArray(o)?Object.fromEntries(Object.keys(o).sort().map(k=>[k,o[k]])):o);
const hash=b=>createHash("sha256").update(b).digest("hex");
function decode(s){
 need(typeof s==="string"&&/^[A-Za-z0-9_-]+$/.test(s));const b=Buffer.from(s,"base64url");need(b.toString("base64url")===s);return b;
}
function json(s){const v=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(decode(s)));need(v&&typeof v==="object"&&!Array.isArray(v));return v}
async function readKeys(fetcher){
 const r=await fetcher(JWKS,{method:"GET",headers:{Accept:"application/json"},redirect:"error",credentials:"omit",cache:"no-store",signal:AbortSignal.timeout(10000)});
 need(r.status===200&&!r.redirected&&(!r.url||r.url===JWKS)&&/^application\/json(?:\s*;|$)/i.test(r.headers.get("content-type")??"")&&r.body);
 const reader=r.body.getReader(),chunks=[];let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;need(size<=65536);chunks.push(value)}}finally{try{await reader.cancel()}catch{}reader.releaseLock()}
 const v=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(chunks)));need(Array.isArray(v.keys)&&v.keys.length>0&&v.keys.length<=32);return v.keys;
}
export function createCustodyOidcAuthenticator({repositoryId,ownerId,subject,fetcher=fetch,clock=Date.now}={}){
 need(id(repositoryId)&&id(ownerId)&&typeof subject==="string"&&subject.length>0&&subject.length<=512&&typeof fetcher==="function");
 return async(token,q)=>{
  try{
   validateCustodyHeadRequest(q,clock());
   need(typeof token==="string"&&token.length<=16384);
   const parts=token.split(".");need(parts.length===3);
   const header=json(parts[0]),p=json(parts[1]),signature=decode(parts[2]);
   need(header.alg==="RS256"&&typeof header.kid==="string"&&/^[A-Za-z0-9._-]{1,256}$/.test(header.kid)&&Object.keys(header).every(k=>["alg","kid","typ","x5t"].includes(k)));
   const binding=q.binding,now=Math.floor(clock()/1000);
   const expected={iss:ISSUER,aud:custodyRequestAudience(q),sub:subject,repository:s.repository,repository_id:repositoryId,repository_owner_id:ownerId,environment:s.environment,event_name:"workflow_dispatch",ref:"refs/heads/main",ref_type:"branch",sha:binding.controller,workflow_ref:s.repository+"/"+s.workflow+"@refs/heads/main",workflow_sha:binding.controller,run_id:String(binding.runId),run_attempt:String(binding.attempt),runner_environment:"github-hosted"};
   need(Object.entries(expected).every(([k,v])=>p[k]===v));
   need([p.iat,p.nbf,p.exp].every(Number.isSafeInteger)&&p.iat<=now+5&&p.nbf<=now&&p.exp>now&&p.iat<=p.exp&&p.exp-p.iat<=600&&p.iat>=now-120&&typeof p.jti==="string"&&p.jti.length>0&&p.jti.length<=256);
   const keys=(await readKeys(fetcher)).filter(k=>k.kid===header.kid);
   need(keys.length===1);const jwk=keys[0];
   need(jwk.kty==="RSA"&&jwk.alg==="RS256"&&jwk.use==="sig"&&typeof jwk.n==="string"&&typeof jwk.e==="string"&&!Object.hasOwn(jwk,"d"));
   const key=createPublicKey({key:{kty:"RSA",n:jwk.n,e:jwk.e},format:"jwk"});
   need(key.asymmetricKeyType==="rsa"&&key.asymmetricKeyDetails.modulusLength>=2048&&key.asymmetricKeyDetails.modulusLength<=4096&&verify("RSA-SHA256",Buffer.from(parts[0]+"."+parts[1]),key,signature));
   const end=Math.floor(clock()/1000);need(end>=now&&p.exp>end);validateCustodyHeadRequest(q,clock());
   return Object.freeze({result:"PASS_CUSTODY_REQUEST_IDENTITY_ONLY",operationalAdmission:"NOT_ATTESTED",requestSha256:hash(canonical(q)),repositoryId,ownerId,runId:binding.runId,attempt:binding.attempt,controller:binding.controller,expiresAt:p.exp});
  }catch{throw Error("HOLD_CUSTODY_OIDC_IDENTITY")}
 };
}
