// Consumidor restrito da prova HMAC. Não fornece autorização de browser.
import {randomBytes} from "node:crypto";
import {e2eScope as s,expectedE2EBindings} from "./permanent-e2e-contract.mjs";
import {route,signRuntimeChallenge,verifyRuntimeAttestation} from "./permanent-runtime-attestation-protocol.mjs";
const need=v=>{if(!v)throw Error("REJECTED")};
const hex=v=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
const host=v=>typeof v==="string"&&v.length<=253&&/^[a-z0-9-]+\.vercel\.app$/.test(v)&&v!==s.alias;
export async function readRuntimeAttestation(e,x,origin,authorization,{fetcher=fetch,clock=Date.now}={}){
 try{
  const key=e.PEOS_RUNTIME_ATTESTATION_KEY;
  need(hex(key)&&hex(x.auth0ClientIdSha256)&&host(origin)&&key!==e.AUTH0_SECRET?.toLowerCase());
  const identity={project:s.project,deployment:x.deployment,candidate:x.candidate,origin};
  const bindings=expectedE2EBindings(x,authorization);
  const now=clock(),at=String(Math.floor(now/1000)),nonce=randomBytes(32).toString("hex");
  need(Number.isFinite(now)&&Date.parse(authorization.issuedAt)<=now&&Date.parse(authorization.expiresAt)-now>600000);
  const headers={Accept:"application/json","Cache-Control":"no-cache","x-peos-nonce":nonce,"x-peos-at":at,"x-peos-proof":signRuntimeChallenge(key,identity,nonce,at)};
  // Bypass opcional, exclusivo do deployment protegido, não encaminhar tokens
  // de GitHub/Vercel/Neon, cookies, ou habilitar redirects.
  if(e.PEOS_VERCEL_AUTOMATION_BYPASS!==undefined){
   const bypass=e.PEOS_VERCEL_AUTOMATION_BYPASS;
   need(typeof bypass==="string"&&bypass.length>0&&bypass.length<=1024&&!/\s|[\u0000-\u001f\u007f]/.test(bypass));
   headers["x-vercel-protection-bypass"]=bypass;
  }
  const r=await fetcher("https://"+origin+route,{method:"POST",headers,redirect:"error",cache:"no-store",credentials:"omit",signal:AbortSignal.timeout(15000)});
  need(r?.status===200&&!r.redirected&&/^application\/json(?:\s*;|$)/i.test(r.headers.get("content-type")??"")&&/(?:^|,)\s*no-store\s*(?:,|$)/i.test(r.headers.get("cache-control")??"")&&r.body);
  const reader=r.body.getReader(),chunks=[];let size=0;
  try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;need(size<=8192);chunks.push(value)}}finally{try{await reader.cancel()}catch{}reader.releaseLock()}
  const bytes=Buffer.concat(chunks),value=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));
  const end=clock();
  need(end>=now&&end-now<=30000&&Date.parse(authorization.expiresAt)-end>600000);
  return verifyRuntimeAttestation(value,key,identity,nonce,at,bindings,x.auth0ClientIdSha256,end);
 }catch{throw Error("HOLD_E2E_RUNTIME_ATTESTATION")}
}
