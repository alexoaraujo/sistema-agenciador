// Fronteira HTTPS do publicador. Não cria listener, DNS ou credenciais.
import {createHash} from "node:crypto";
import {validateCustodyHeadRequest} from "./permanent-e2e-custody-head-protocol.mjs";
const need=v=>{if(!v)throw Error("REJECTED")};
const hash=b=>createHash("sha256").update(b).digest("hex");
const canonical=v=>JSON.stringify(v,(_,o)=>o&&typeof o==="object"&&!Array.isArray(o)?Object.fromEntries(Object.keys(o).sort().map(k=>[k,o[k]])):o);
const jwt=v=>typeof v==="string"&&v.length<=16384&&/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(v);
export const custodyHeadPath="/v1/peos/custody-head";
export const custodyRequestAudience=q=>"urn:peos:custody-head:"+hash(canonical(q));
function endpoint(origin,expected){
 need(typeof origin==="string"&&/^https:\/\/[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$/.test(origin)&&origin.length<=253&&new URL(origin).origin===origin&&hash(origin)===expected);
 return origin+custodyHeadPath;
}
async function bodyJson(message,limit,requireCanonical=false){
 need(/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(message.headers.get("content-type")??"")&&message.body);
 const reader=message.body.getReader(),chunks=[];let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;need(size<=limit);chunks.push(value)}}finally{try{await reader.cancel()}catch{}reader.releaseLock()}
 const text=new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(chunks));
 const value=JSON.parse(text);need(value&&typeof value==="object"&&!Array.isArray(value));
 if(requireCanonical)need(text===canonical(value));
 return value;
}
export function createCustodyHttpTransport({origin,expectedOriginSha256,getIdentityToken,fetcher=fetch,clock=Date.now}={}){
 const url=endpoint(origin,expectedOriginSha256);need(typeof getIdentityToken==="function"&&typeof fetcher==="function");
 return async request=>{
  try{
   const q=structuredClone(request);validateCustodyHeadRequest(q,clock());
   const token=await getIdentityToken(custodyRequestAudience(q));need(jwt(token));
   validateCustodyHeadRequest(q,clock());
   const body=canonical(q);need(Buffer.byteLength(body)<=16384);
   const response=await fetcher(url,{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json",Accept:"application/json","Cache-Control":"no-store"},body,redirect:"error",credentials:"omit",cache:"no-store",signal:AbortSignal.timeout(25000)});
   need(response.status===200&&!response.redirected&&(!response.url||response.url===url)&&response.headers.get("cache-control")==="no-store");
   const result=await bodyJson(response,16384,true);validateCustodyHeadRequest(q,clock());
   return result; // a assinatura é verificada pelo cliente Ed25519.
  }catch{throw Error("HOLD_CUSTODY_HTTP_TRANSPORT")}
 };
}
export function createCustodyHttpHandler({origin,expectedOriginSha256,authenticate,publish,clock=Date.now}={}){
 const url=endpoint(origin,expectedOriginSha256);need(typeof authenticate==="function"&&typeof publish==="function");
 const reply=(value,status)=>new Response(canonical(value),{status,headers:{"content-type":"application/json","cache-control":"no-store"}});
 return async request=>{
  try{
   need(request instanceof Request&&request.url===url&&request.method==="POST"&&!request.headers.has("cookie")&&!request.headers.has("content-encoding"));
   const auth=request.headers.get("authorization");need(typeof auth==="string"&&auth.startsWith("Bearer ")&&jwt(auth.slice(7)));
   const q=await bodyJson(request,16384,true);validateCustodyHeadRequest(q,clock());
   const identity=await authenticate(auth.slice(7),structuredClone(q));
   need(identity?.result==="PASS_CUSTODY_REQUEST_IDENTITY_ONLY"&&identity.operationalAdmission==="NOT_ATTESTED"&&identity.requestSha256===hash(canonical(q)));
   validateCustodyHeadRequest(q,clock());
   const response=await publish(q,identity);
   need(Buffer.byteLength(canonical(response))<=16384);
   return reply(response,200);
  }catch{return reply({result:"HOLD_CUSTODY_HTTP_REQUEST"},403)}
 };
}
