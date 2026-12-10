// Prova restrita da configuração efetiva, não da conectividade ou admissão.
import {createHmac,createHash,timingSafeEqual} from "node:crypto";
import {runtimeDatabaseBinding} from "./database-binding.mjs";
import {operationalBinding} from "./operational-binding.mjs";

const project="prj_I7D83LpNZQRk3i2ljbeiCFNqTCkx";
const alias="sistema-agenciador-peos-p2-git-preview-aoa4.vercel.app";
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
// Next.js pode representar um POST vazio com um ReadableStream. Exigir
// EOF na primeira leitura, sem acumular bytes nem confiar só no cabeçalho.
export async function attestRuntimeRequest(env,config,request,clock=Date.now){
 try{
  const length=request.headers.get("content-length");
  if(request.method!=="POST"||request.bodyUsed||request.signal.aborted||
     (length!==null&&length!=="0")||request.headers.has("transfer-encoding"))return null;
  if(request.body!==null){
   const reader=request.body.getReader();
   let timer;
   try{
    const timeout=new Promise(resolve=>{timer=setTimeout(()=>resolve(null),1000)});
    const first=await Promise.race([reader.read(),timeout]);
    if(!first?.done)return null;
   }finally{
    clearTimeout(timer);
    void reader.cancel().catch(()=>{});
    reader.releaseLock();
   }
  }
  if(request.signal.aborted)return null;
  // Conferir tempo e autorização depois da leitura. Preservar a URL literal.
  const {url,method,headers}=request;
  return attestRuntime(env,config,{url,method,headers,body:null},clock());
 }catch{return null}
}

// Sem consulta externa, sem SQL, sem estado, sem log. Falhas não distinguíveis.
export function attestRuntime(env,config,req,now=Date.now()){
 try{
  const key=env.PEOS_RUNTIME_ATTESTATION_KEY;
  if(!hex(key)||key===env.AUTH0_SECRET?.toLowerCase()||env.VERCEL!=="1"||env.VERCEL_ENV!=="preview"||env.VERCEL_GIT_COMMIT_REF!=="preview"||env.VERCEL_PROJECT_ID!==project||env.VERCEL_GIT_REPO_OWNER!=="alexoaraujo"||env.VERCEL_GIT_REPO_SLUG!=="sistema-agenciador")return null;
  const x={project:env.VERCEL_PROJECT_ID,deployment:env.VERCEL_DEPLOYMENT_ID,candidate:env.VERCEL_GIT_COMMIT_SHA,origin:env.VERCEL_URL};
  if(!identity(x)||x.origin===alias||env.PEOS_PREVIEW_BUILD_APPROVED_SHA!==x.candidate||env.APP_BASE_URL!=="https://"+alias)return null;
  const url=new URL(req.url);
  if(req.method!=="POST"||url.origin!=="https://"+x.origin||url.pathname!==route||url.href!=="https://"+x.origin+route||url.search||url.hash||req.body!==null)return null;
  const nonce=req.headers.get("x-peos-nonce"),at=req.headers.get("x-peos-at"),proof=req.headers.get("x-peos-proof");
  if(!hex(nonce)||!fresh(at,now)||!equal(proof,signRuntimeChallenge(key,x,nonce,at)))return null;
  if(!config||config.appBaseUrl!==env.APP_BASE_URL||config.clientId!==env.AUTH0_CLIENT_ID||typeof config.clientId!=="string"||!config.clientId||config.domain!==env.AUTH0_DOMAIN||config.issuer!==env.AUTH0_ISSUER||config.subject!==env.AGENCY_OWNER_SUB||!config.clientSecret||!config.secret||config.clientSecret!==env.AUTH0_CLIENT_SECRET||config.secret!==env.AUTH0_SECRET||key===config.clientSecret.toLowerCase())return null;
  // Reusar a validação efetiva de ambos os caminhos; nunca retornar a URL.
  if(!runtimeDatabaseBinding(env,now)||!operationalBinding(env,now))return null;
  const buildBindings=Object.fromEntries(keys.map(k=>[k,env[k]]));
  if(!keys.every(k=>typeof buildBindings[k]==="string"))return null;
  const payload={version:1,...x,nonce,at,observedAt:String(Math.floor(now/1000)),buildBindings,auth0ClientIdSha256:createHash("sha256").update(config.clientId).digest("hex"),runtimeBinding:"VALID_FORMAT_AND_POLICY_ONLY",operationalAdmission:"NOT_ATTESTED"};
  // A serialização do objeto interno usa ordem fixa, verificada no consumidor.
  return {payload,signature:mac(key,"response",canonical({...payload,buildBindings:canonical(buildBindings)}))};
 }catch{return null}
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
