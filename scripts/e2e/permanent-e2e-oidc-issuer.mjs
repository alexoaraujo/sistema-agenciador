// Emissão OIDC restrita ao executor main-only. Sem workflow live ou cache
// em disco. O destinatário deve verificar assinatura e autorização.
import {verifyE2EExecutor,verifyE2EAuthorization,e2eScope as s} from "./permanent-e2e-contract.mjs";
const need=v=>{if(!v)throw Error("REJECTED")};
const VERCEL="https://github.com/alexoaraujo";
const audience=v=>v===VERCEL||typeof v==="string"&&/^urn:peos:custody-head:[a-f0-9]{64}$/.test(v);
const credential=v=>typeof v==="string"&&v.length>0&&v.length<=16384&&/^[\x21-\x7e]+$/.test(v);
function endpoint(value){
 need(typeof value==="string"&&value.length<=8192&&!/[\s\\]/.test(value));
 const u=new URL(value);
 need(u.protocol==="https:"&&!u.port&&!u.username&&!u.password&&!u.hash&&/^pipelines[a-z0-9-]*\.actions\.githubusercontent\.com$/.test(u.hostname)&&/\/oidctoken$/i.test(u.pathname));
 need(!u.searchParams.has("audience"));
 return u;
}
function claims(token){
 need(typeof token==="string"&&token.length<=16384&&/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token));
 const part=token.split(".")[1],b=Buffer.from(part,"base64url");
 need(b.toString("base64url")===part);
 const p=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(b));need(p&&typeof p==="object"&&!Array.isArray(p));return p;
}
export function createPreparedOidcIssuer(e,checkout,x,{guard,fetcher=fetch,clock=Date.now}={}){
 try{
  verifyE2EExecutor(e,checkout,x);
  const raw=e.PEOS_PERMANENT_E2E_AUTHORIZATION,requestUrl=e.ACTIONS_ID_TOKEN_REQUEST_URL,requestToken=e.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
  endpoint(requestUrl);need(credential(requestToken)&&typeof guard==="function"&&typeof fetcher==="function");
  const check=()=>{
   verifyE2EExecutor(e,checkout,x);verifyE2EAuthorization(raw,e.PEOS_PERMANENT_E2E_AUTHORIZATION,x,clock());
   need(e.ACTIONS_ID_TOKEN_REQUEST_URL===requestUrl&&e.ACTIONS_ID_TOKEN_REQUEST_TOKEN===requestToken);
  };
  return async aud=>{
   try{
    need(audience(aud));check();await guard();check();
    const u=endpoint(requestUrl);u.searchParams.set("audience",aud);
    const r=await fetcher(u.href,{method:"GET",headers:{Authorization:"Bearer "+requestToken,Accept:"application/json"},redirect:"error",credentials:"omit",cache:"no-store",signal:AbortSignal.timeout(10000)});
    need(r.status===200&&!r.redirected&&(!r.url||r.url===u.href)&&/^application\/json(?:\s*;|$)/i.test(r.headers.get("content-type")??"")&&r.body);
    const stream=r.body.getReader(),parts=[];let size=0;
    try{while(true){const {done,value}=await stream.read();if(done)break;size+=value.byteLength;need(size<=32768);parts.push(value)}}finally{try{await stream.cancel()}catch{}stream.releaseLock()}
    const token=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(parts))).value;
    // Decodificação local serve apenas para sanity check, não autenticação.
    const p=claims(token),now=Math.floor(clock()/1000);
    const expected={iss:"https://token.actions.githubusercontent.com",aud,repository:s.repository,environment:s.environment,event_name:"workflow_dispatch",ref:"refs/heads/main",sha:x.controller,workflow_ref:s.repository+"/"+s.workflow+"@refs/heads/main",workflow_sha:x.controller,run_id:String(x.runId),run_attempt:String(x.attempt),runner_environment:"github-hosted"};
    need(Object.entries(expected).every(([k,v])=>p[k]===v)&&Number.isSafeInteger(p.exp)&&p.exp>now+30&&Number.isSafeInteger(p.iat)&&p.iat<=now+5&&p.exp-p.iat<=600);
    check();return token;
   }catch{throw Error("HOLD_PREPARED_OIDC_ISSUANCE")}
  };
 }catch{throw Error("HOLD_PREPARED_OIDC_CONFIG")}
}
