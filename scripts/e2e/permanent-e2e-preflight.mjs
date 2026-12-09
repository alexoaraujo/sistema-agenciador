// Pré-validação autenticada, sem browser, mutação ou credenciais SQL.
// Não confunde metadados correntes do projeto com bindings de deployment.
import {e2eScope as s,verifyE2EExecutor,verifyE2EAuthorization} from "./permanent-e2e-contract.mjs";
import {verifyProtection} from "./permanent-probe-admission.mjs";
import {verifyPermanentNeonReadback} from "./permanent-neon-contract.mjs";
import {recoverProbeReceipt} from "./permanent-probe-artifact.mjs";
import {readRuntimeAttestation} from "./permanent-e2e-runtime-readback.mjs";
const KEY="PEOS_PERMANENT_E2E_AUTHORIZATION";
const TEAM="team_oZwyOnhX8Gfx4JNflFubUelo";
const need=(v,reason)=>{if(!v)throw Error(reason)};
const token=v=>typeof v==="string"&&v.length>0&&v.length<=8192&&!/\s|[\u0000-\u001f\u007f]/.test(v);
const host=v=>typeof v==="string"&&v.length<=253&&/^[a-z0-9-]+\.vercel\.app$/.test(v);
function reader(origin,secret,fetcher){
 return async path=>{
  try{
   const u=new URL(path,origin);
   need(u.origin===origin&&!u.username&&!u.password&&!u.hash,"ORIGIN");
   const r=await fetcher(u.href,{method:"GET",headers:{Authorization:"Bearer "+secret,Accept:"application/json","Cache-Control":"no-cache"},redirect:"error",cache:"no-store",signal:AbortSignal.timeout(15000)});
   need(r?.status===200&&!r.redirected&&/^application\/(?:json|[a-z0-9.+-]+\+json)(?:\s*;|$)/i.test(r.headers.get("content-type")??"")&&!r.headers.get("link")?.includes('rel="next"'),"HTTP");
   const reader=r.body.getReader(),chunks=[];let size=0;
   try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;need(size<=1024*1024,"SIZE");chunks.push(value)}}finally{try{await reader.cancel()}catch{}reader.releaseLock()}
   const v=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(chunks)));
   need(v&&typeof v==="object"&&!Array.isArray(v),"JSON");return v;
  }catch{throw Error("HOLD_E2E_PROVIDER_READBACK")}
 };
}
export function verifyE2EIdentity(d,x){
 const env=d.environment;
 need(env?.name===s.environment,"E2E_ENVIRONMENT_REJECTED");
 // Reusa a política revisada, mantendo exigência explícita do nome E2E.
 verifyProtection({...env,name:"AGENCY-P2-Permanent-Preview-Probe"},d.policies);
 need(d.main?.ref==="refs/heads/main"&&d.main.object?.sha===x.controller&&d.preview?.ref==="refs/heads/preview"&&d.preview.object?.sha===x.candidate,"E2E_REF_REJECTED");
 const r=d.run;
 need(r?.id===x.runId&&r.run_attempt===x.attempt&&r.event==="workflow_dispatch"&&r.status==="in_progress"&&r.head_branch==="main"&&r.head_sha===x.controller&&r.path===s.workflow&&r.repository?.full_name===s.repository&&r.head_repository?.full_name===s.repository,"E2E_RUN_REJECTED");
 const correct=v=>v?.id===x.deployment&&v.projectId===s.project&&v.readyState==="READY"&&(v.target===null||v.target==="preview")&&v.meta?.githubCommitRef==="preview"&&v.meta?.githubCommitSha===x.candidate&&v.meta?.githubOrg==="alexoaraujo"&&v.meta?.githubRepo==="sistema-agenciador"&&host(v.url);
 need(correct(d.deployment)&&correct(d.aliasLookup)&&correct(d.originLookup)&&d.deployment.url===d.aliasLookup.url&&d.deployment.url===d.originLookup.url&&Array.isArray(d.aliases?.aliases)&&!d.aliases.pagination?.next&&d.aliases.aliases.some(v=>(typeof v==="string"?v:v?.alias)===s.alias),"E2E_DEPLOYMENT_IDENTITY_REJECTED");
 verifyPermanentNeonReadback("preview",d.neonBranch,d.neonEndpoint);
 need(Object.hasOwn(d.neonBranch,"expires_at")&&d.neonBranch.expires_at===null,"E2E_NEON_PERMANENCE_REJECTED");
 return Object.freeze({origin:d.deployment.url});
}
async function snapshot(e,x,raw,fetcher,clock){
 const gh=reader("https://api.github.com",e.PEOS_GITHUB_READ_TOKEN,fetcher),vc=reader("https://api.vercel.com",e.VERCEL_READ_TOKEN,fetcher),neon=reader("https://console.neon.tech",e.AGENCY_P2_NEON_METADATA_TOKEN,fetcher);
 const g="/repos/"+s.repository,h=g+"/environments/"+s.environment,n="/api/v2/projects/"+s.neonProject;
 const v=p=>vc(p+(p.includes("?")?"&":"?")+"teamId="+TEAM);
 const [main,preview,environment,policies,run,authorization,deployment,aliases,nb,ne]=await Promise.all([
  gh(g+"/git/ref/heads/main"),gh(g+"/git/ref/heads/preview"),gh(h),gh(h+"/deployment-branch-policies?per_page=100"),gh(g+"/actions/runs/"+x.runId),gh(h+"/variables/"+KEY),
  v("/v13/deployments/"+x.deployment),v("/v2/deployments/"+x.deployment+"/aliases"),neon(n+"/branches/"+s.neonBranch),neon(n+"/endpoints/"+s.neonEndpoint)
 ]);
 need(authorization?.name===KEY,"E2E_AUTHORIZATION_READBACK_REJECTED");
 verifyE2EAuthorization(raw,authorization.value,x,clock());
 need(host(deployment?.url)&&deployment.id===x.deployment&&deployment.projectId===s.project,"E2E_ORIGIN_REJECTED");
 const [aliasLookup,originLookup]=await Promise.all([v("/v13/deployments/"+s.alias),v("/v13/deployments/"+deployment.url)]);
 return verifyE2EIdentity({main,preview,environment,policies,run,deployment,aliases,aliasLookup,originLookup,neonBranch:nb.branch,neonEndpoint:ne.endpoint},x);
}
export async function readE2EPrerequisites(e,checkout,x,{fetcher=fetch,clock=Date.now}={}){
 try{
  verifyE2EExecutor(e,checkout,x);
  const raw=e[KEY];
  verifyE2EAuthorization(raw,raw,x,clock());
  need([e.PEOS_GITHUB_READ_TOKEN,e.VERCEL_READ_TOKEN,e.AGENCY_P2_NEON_METADATA_TOKEN].every(token),"E2E_TOKEN_REJECTED");
  const first=await snapshot(e,x,raw,fetcher,clock);
  const receipt=await recoverProbeReceipt(e.PEOS_GITHUB_READ_TOKEN,x,{fetcher,clock});
  need(receipt.result==="PASS_PROBE_RECEIPT_ARTIFACT_RECOVERY_ONLY"&&receipt.operationalAdmission==="NOT_ATTESTED","E2E_PROBE_RECEIPT_REJECTED");
  const after=await snapshot(e,x,raw,fetcher,clock);
  need(first.origin===after.origin,"E2E_DEPLOYMENT_CHANGED");
  const authorization=verifyE2EAuthorization(raw,e[KEY],x,clock());
  // Sem chave dedicada, a evidência continua indisponível; não consultar a rota.
  if(!e.PEOS_RUNTIME_ATTESTATION_KEY)return Object.freeze({result:"HOLD_E2E_IMMUTABLE_BINDINGS_UNATTESTED",identity:"PASS",probeReceipt:"PASS",artifactId:receipt.artifactId,operationalAdmission:"NOT_ATTESTED",liveExecutionAuthorized:false});
  const attestation=await readRuntimeAttestation(e,x,after.origin,authorization,{fetcher,clock});
  need(attestation.result==="PASS_RUNTIME_CONFIGURATION_ATTESTATION_ONLY","E2E_ATTESTATION_REJECTED");
  const final=await snapshot(e,x,raw,fetcher,clock);
  need(final.origin===after.origin,"E2E_DEPLOYMENT_CHANGED");
  verifyE2EAuthorization(raw,e[KEY],x,clock());
  // A prova HMAC não substitui validação administrativa Auth0 e demais gates.
  return Object.freeze({result:"PASS_E2E_PREREQUISITES_CONFIGURATION_ONLY",identity:"PASS",probeReceipt:"PASS",runtimeConfiguration:"PASS",artifactId:receipt.artifactId,operationalAdmission:"NOT_ATTESTED",liveExecutionAuthorized:false});
 }catch{throw Error("HOLD_PERMANENT_E2E_PREFLIGHT")}
}

// Guard de configuração recorrente, não substitui Probe recuperado,
// validação administrativa Auth0, custódia ou autorização operacional.
// O controlador futuro deve executar readE2EPrerequisites antes de criá-lo.
export function createE2EConfigurationGuard(e,checkout,x,{fetcher=fetch,clock=Date.now}={}){
 const expected=Object.freeze({...x}),raw=e[KEY];
 const fields=["PEOS_GITHUB_READ_TOKEN","VERCEL_READ_TOKEN","AGENCY_P2_NEON_METADATA_TOKEN","PEOS_RUNTIME_ATTESTATION_KEY","PEOS_VERCEL_AUTOMATION_BYPASS","AUTH0_SECRET"];
 const bound=Object.freeze(Object.fromEntries(fields.map(k=>[k,e[k]])));
 let busy=false,failed=false,origin;
 const check=()=>{
  verifyE2EExecutor(e,checkout,expected);
  need(fields.every(k=>bound[k]===e[k]),"E2E_GUARD_BINDINGS_CHANGED");
  need(fields.slice(0,3).every(k=>token(bound[k]))&&/^[a-f0-9]{64}$/.test(bound.PEOS_RUNTIME_ATTESTATION_KEY??""),"E2E_GUARD_CREDENTIAL_REJECTED");
  return verifyE2EAuthorization(raw,e[KEY],expected,clock());
 };
 return async()=>{
  if(busy||failed)throw Error("HOLD_E2E_CONFIGURATION_GUARD");
  busy=true;
  try{
   check();
   const first=await snapshot(e,expected,raw,fetcher,clock);
   need(origin===undefined||origin===first.origin,"E2E_GUARD_ORIGIN_CHANGED");
   const authorization=check();
   const proof=await readRuntimeAttestation(e,expected,first.origin,authorization,{fetcher,clock});
   need(proof.result==="PASS_RUNTIME_CONFIGURATION_ATTESTATION_ONLY"&&proof.operationalAdmission==="NOT_ATTESTED","E2E_GUARD_PROOF_REJECTED");
   check();
   const last=await snapshot(e,expected,raw,fetcher,clock);
   need(first.origin===last.origin,"E2E_GUARD_ORIGIN_CHANGED");
   check();origin=last.origin;
   return Object.freeze({result:"PASS_E2E_CONFIGURATION_GUARD_ONLY",operationalAdmission:"NOT_ATTESTED",liveExecutionAuthorized:false});
  }catch{failed=true;throw Error("HOLD_E2E_CONFIGURATION_GUARD")}
  finally{busy=false}
 };
}

// Readback independente da configuração de custódia, somente leitura.
// Não cria a variável, nem aceita o valor local como evidência remota.
export async function readProtectedCustodyAuthorization(e,checkout,x,{fetcher=fetch}={}){
 try{
  verifyE2EExecutor(e,checkout,x);
  need(token(e.PEOS_GITHUB_READ_TOKEN),"E2E_TOKEN_REJECTED");
  const gh=reader("https://api.github.com",e.PEOS_GITHUB_READ_TOKEN,fetcher);
  const name="PEOS_PERMANENT_E2E_CUSTODY_AUTHORIZATION";
  const r=await gh("/repos/"+s.repository+"/environments/"+s.environment+"/variables/"+name);
  need(r?.name===name&&typeof r.value==="string"&&r.value.length<=4096,"CUSTODY_AUTHORIZATION_READBACK_REJECTED");
  return r.value;
 }catch{throw Error("HOLD_CUSTODY_AUTHORIZATION_READBACK")}
}
