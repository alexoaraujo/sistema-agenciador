// Transporte de leitura, sem CLI, sem workflow live e sem acesso SQL.
// Recebe tokens restritos somente quando integrado a um executor protegido revisado.
import {scope,verifyExecutor,verifyAuthorization,verifyReadback} from "./permanent-probe-admission.mjs";
import {verifyProbeInventory} from "./permanent-probe-inventory.mjs";

const TEAM="team_oZwyOnhX8Gfx4JNflFubUelo";
const KEY="PEOS_PERMANENT_PROBE_AUTHORIZATION";
const LIMIT=1024*1024;
const need=(ok,code)=>{if(!ok)throw Error(code)};
const tokenOk=v=>typeof v==="string"&&v.length>0&&v.length<=8192&&!/\s|[\u0000-\u001f\u007f]/.test(v);
const sha=v=>typeof v==="string"&&/^[a-f0-9]{40}$/.test(v);
const id=v=>Number.isSafeInteger(v)&&v>0;
const depId=v=>typeof v==="string"&&/^dpl_[A-Za-z0-9]+$/.test(v);
const hostname=v=>typeof v==="string"&&v.length<=253&&/^[a-z0-9-]+\.vercel\.app$/.test(v);

async function boundedJson(res) {
 need(res?.ok===true&&res.status===200&&!res.redirected,"READBACK_HTTP_REJECTED");
 need(/^application\/(?:json|[a-z0-9.+-]+\+json)(?:\s*;|$)/i.test(res.headers?.get("content-type")??""),"READBACK_CONTENT_TYPE_REJECTED");
 const length=res.headers.get("content-length");
 need(length===null||(/^\d+$/.test(length)&&Number(length)<=LIMIT),"READBACK_SIZE_REJECTED");
 need(res.body&&typeof res.body.getReader==="function","READBACK_BODY_REJECTED");
 const reader=res.body.getReader(),decoder=new TextDecoder("utf-8",{fatal:true});
 let bytes=0,body="";
 try {
  while(true){
   const {done,value}=await reader.read();if(done)break;
   bytes+=value.byteLength;need(bytes<=LIMIT,"READBACK_SIZE_REJECTED");
   body+=decoder.decode(value,{stream:true});
  }
  body+=decoder.decode();
 }finally{try{await reader.cancel()}catch{}reader.releaseLock()}
 let parsed;try{parsed=JSON.parse(body)}catch{throw Error("READBACK_JSON_REJECTED")}
 need(parsed&&typeof parsed==="object"&&!Array.isArray(parsed),"READBACK_JSON_REJECTED");
 return parsed;
}
function reader(origin,token,fetcher) {
 return async path=>{
  const url=new URL(path,origin);
  need(url.origin===origin&&url.protocol==="https:"&&!url.username&&!url.password&&!url.hash,"READBACK_ORIGIN_REJECTED");
  try {
   const res=await fetcher(url.href,{method:"GET",headers:{Authorization:"Bearer "+token,Accept:"application/json","Cache-Control":"no-cache"},redirect:"error",cache:"no-store",signal:AbortSignal.timeout(15000)});
   return await boundedJson(res);
  }catch{throw Error("READBACK_REJECTED")}
 };
}
function deploymentMatches(d,expected){
 return d?.id===expected.deployment&&d.projectId===scope.project&&d.readyState==="READY"&&(d.target===null||d.target==="preview")&&d.meta?.githubCommitSha===expected.candidate&&d.meta?.githubCommitRef==="preview"&&d.meta?.githubOrg==="alexoaraujo"&&d.meta?.githubRepo==="sistema-agenciador"&&hostname(d.url);
}
async function snapshot(e,expected,checkout,raw,fetcher,clock){
 const gh=reader("https://api.github.com",e.PEOS_GITHUB_READ_TOKEN,fetcher);
 const vc=reader("https://api.vercel.com",e.VERCEL_READ_TOKEN,fetcher);
 const neon=reader("https://console.neon.tech",e.AGENCY_P2_NEON_METADATA_TOKEN,fetcher);
 const g="/repos/"+scope.repository,env=g+"/environments/"+scope.environment;
 const v=p=>vc(p+(p.includes("?")?"&":"?")+"teamId="+TEAM);
 const n="/api/v2/projects/"+scope.neonProject;
 const [main,preview,environment,policies,run,authorization,deployment,aliases,nb,ne,roleData,inventory]=await Promise.all([
  gh(g+"/git/ref/heads/main"),gh(g+"/git/ref/heads/preview"),
  gh(env),gh(env+"/deployment-branch-policies?per_page=100"),gh(g+"/actions/runs/"+expected.runId),
  gh(env+"/variables/"+KEY),v("/v13/deployments/"+expected.deployment),v("/v2/deployments/"+expected.deployment+"/aliases"),
  neon(n+"/branches/"+scope.neonBranch),neon(n+"/endpoints/"+scope.neonEndpoint),
  neon(n+"/branches/"+scope.neonBranch+"/roles"),v("/v9/projects/"+scope.project+"/env?decrypt=false")
 ]);
 need(authorization?.name===KEY&&!policies?.pagination?.next&&!aliases?.pagination?.next&&!roleData?.pagination?.next&&!roleData?.pagination?.cursor,"READBACK_INCOMPLETE");
 verifyProbeInventory(inventory,expected.candidate);
 // Valida identidade antes de usar qualquer hostname retornado como segmento de caminho.
 need(deploymentMatches(deployment,expected),"DEPLOYMENT_REJECTED");
 const [originLookup,aliasLookup]=await Promise.all([
  v("/v13/deployments/"+deployment.url),v("/v13/deployments/"+scope.alias)
 ]);
 need(deploymentMatches(originLookup,expected)&&deploymentMatches(aliasLookup,expected)&&originLookup.url===deployment.url&&aliasLookup.url===deployment.url,"ORIGIN_OR_ALIAS_REJECTED");
 // Não propagar campos extras (inclusive possíveis campos de credenciais).
 need(Array.isArray(roleData.roles),"ROLE_READBACK_REJECTED");
 const roles=roleData.roles.map(r=>({name:r?.name,branch_id:r?.branch_id,authentication_method:r?.authentication_method}));
 for(const name of ["agenciador_runtime_login","agenciador_concurrency_login"])need(roles.filter(r=>r.name===name).length===1,"ROLE_DUPLICATE_REJECTED");
 const result=verifyReadback({executor:e,checkout,main,preview,environment,policies,run,authorization,deployment,aliases,originLookup,aliasLookup,neonBranch:nb.branch,neonEndpoint:ne.endpoint,roles},expected,raw,clock());
 return {result,origin:deployment.url};
}

// Dependências injetáveis para teste sem rede. Não é interface de admissão operacional.
export async function readPermanentProbe(e,checkout,expected,{fetcher=fetch,clock=Date.now}={}){
 try {
  need(sha(expected?.controller)&&sha(expected?.candidate)&&depId(expected?.deployment)&&id(expected?.runId)&&id(expected?.attempt),"INPUT_REJECTED");
  verifyExecutor(e,checkout,expected);
  const raw=e[KEY];
  verifyAuthorization(raw,raw,expected,clock());
  need([e.PEOS_GITHUB_READ_TOKEN,e.VERCEL_READ_TOKEN,e.AGENCY_P2_NEON_METADATA_TOKEN].every(tokenOk),"READ_TOKEN_REJECTED");
  const first=await snapshot(e,expected,checkout,raw,fetcher,clock);
  const second=await snapshot(e,expected,checkout,raw,fetcher,clock);
  need(first.origin===second.origin&&JSON.stringify(first.result)===JSON.stringify(second.result),"READBACK_CHANGED");
  verifyAuthorization(raw,raw,expected,clock());
  return Object.freeze({result:"PASS_PERMANENT_PROBE_TRANSPORT_READBACK_ONLY",operationalAdmission:"NOT_ATTESTED",liveExecutionAuthorized:false});
 }catch{throw Error("HOLD_PERMANENT_PROBE_READBACK")}
}
