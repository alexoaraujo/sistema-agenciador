// Contrato offline. Não faz login, SQL, alterações Vercel ou publicação de status.
import {scope as probe} from "./permanent-probe-admission.mjs";
export const e2eScope=Object.freeze({...probe,environment:"AGENCY-P2-Permanent-Preview-E2E",workflow:".github/workflows/peos-permanent-preview-e2e.yml"});
export const resources=Object.freeze(["companies","drivers","vehicles","loads","freights"]);
const need=(ok,code)=>{if(!ok)throw Error(code)};
const sha=v=>typeof v==="string"&&/^[a-f0-9]{40}$/.test(v);
const digest=v=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
const dep=v=>typeof v==="string"&&/^dpl_[A-Za-z0-9]+$/.test(v);
const id=v=>Number.isSafeInteger(v)&&v>0;
const exact=(o,keys)=>o&&typeof o==="object"&&!Array.isArray(o)&&JSON.stringify(Object.keys(o).sort())===JSON.stringify([...keys].sort());
const canonical=o=>JSON.stringify(Object.fromEntries(Object.keys(o).sort().map(k=>[k,o[k]])));
const time=v=>typeof v==="string"&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(Date.parse(v)).toISOString()===v.replace("Z",".000Z")?Date.parse(v):NaN;
const shared=["repository","project","alias","neonProject","neonBranch","neonEndpoint","database"];
const binding=["controller","candidate","deployment","probeDeployment","probeRunId","probeAttempt","probeReceiptSha256","runId","attempt","auth0ClientIdSha256"];
const authFields=["version","purpose","environment",...shared,...binding,"issuedAt","expiresAt","revoked"];

export function verifyE2EExecutor(e,checkout,x){
 need(e?.GITHUB_REPOSITORY===e2eScope.repository&&e.GITHUB_EVENT_NAME==="workflow_dispatch"&&e.GITHUB_REF==="refs/heads/main"&&e.GITHUB_WORKFLOW_REF===e2eScope.repository+"/"+e2eScope.workflow+"@refs/heads/main","E2E_EXECUTOR_REJECTED");
 need(sha(checkout)&&checkout===x?.controller&&e.GITHUB_SHA===checkout&&e.GITHUB_WORKFLOW_SHA===checkout,"E2E_SHA_REJECTED");
 need(id(x.runId)&&id(x.attempt)&&e.GITHUB_RUN_ID===String(x.runId)&&e.GITHUB_RUN_ATTEMPT===String(x.attempt),"E2E_RUN_REJECTED");
}
export function verifyE2EAuthorization(raw,current,x,now){
 need(typeof raw==="string"&&raw.length<=4096&&raw===current,"E2E_AUTHORIZATION_CHANGED");
 let a;try{a=JSON.parse(raw)}catch{throw Error("E2E_AUTHORIZATION_JSON_REJECTED")}
 need(exact(a,authFields)&&canonical(a)===raw,"E2E_AUTHORIZATION_FORMAT_REJECTED");
 need(a.version===1&&a.purpose==="permanent-preview-auth0-e2e"&&a.environment===e2eScope.environment&&a.revoked===false,"E2E_PURPOSE_REJECTED");
 for(const k of shared)need(a[k]===e2eScope[k],"E2E_SCOPE_REJECTED");
 for(const k of binding)need(a[k]===x?.[k],"E2E_BINDING_REJECTED");
 need(sha(a.controller)&&sha(a.candidate)&&dep(a.deployment)&&dep(a.probeDeployment)&&a.deployment!==a.probeDeployment&&id(a.probeRunId)&&id(a.probeAttempt)&&id(a.runId)&&id(a.attempt)&&a.probeRunId!==a.runId&&digest(a.probeReceiptSha256)&&digest(a.auth0ClientIdSha256),"E2E_BINDING_FORMAT_REJECTED");
 const start=time(a.issuedAt),end=time(a.expiresAt);
 // Reserva mínima de dez minutos antes de começar CRUD, para cleanup.
 need(Number.isFinite(now)&&Number.isFinite(start)&&Number.isFinite(end)&&start<=now&&end-start<=3600000&&end-now>600000,"E2E_TIME_REJECTED");
 return Object.freeze({issuedAt:a.issuedAt,expiresAt:a.expiresAt});
}

// Esta função valida o formato de uma evidência, não sua autenticidade.
// O futuro transporte protegido deve recuperar artefato imutável e jobs
// do run/attempt exatos, verificar digest e cadeia de custódia, sem aceitar
// recibo fornecido pelo operador ou marcador isolado de log.
export function verifyProbePrerequisite(r,x,now){
 const fields=["version","purpose","result","operationalAdmission","controller","candidate","deployment","runId","attempt","receiptSha256","completedAt","cleanup",...shared];
 need(exact(r,fields)&&r.version===1&&r.purpose==="permanent-preview-probe-read-only"&&r.result==="PASS_PERMANENT_PREVIEW_PROBE_ONLY_NOT_ADMISSION"&&r.operationalAdmission==="NOT_ATTESTED"&&r.cleanup==="PASS","PROBE_EVIDENCE_REJECTED");
 for(const k of shared)need(r[k]===e2eScope[k],"PROBE_SCOPE_REJECTED");
 need(sha(r.controller)&&r.controller===x.controller&&sha(r.candidate)&&r.candidate===x.candidate&&dep(r.deployment)&&r.deployment===x.probeDeployment&&r.deployment!==x.deployment&&id(r.runId)&&r.runId===x.probeRunId&&id(r.attempt)&&r.attempt===x.probeAttempt&&digest(r.receiptSha256)&&r.receiptSha256===x.probeReceiptSha256,"PROBE_BINDING_REJECTED");
 const end=time(r.completedAt);
 need(Number.isFinite(now)&&Number.isFinite(end)&&end<=now&&now-end<=3600000,"PROBE_FRESHNESS_REJECTED");
 return Object.freeze({result:"PASS_PROBE_RECEIPT_SHAPE_ONLY",operationalAdmission:"NOT_ATTESTED"});
}

// Recebe exclusivamente metadados verificados de um deployment imutável,
// nunca o inventário atual do painel como substituto do snapshot de build.
export function expectedE2EBindings(x,authorization){
 const host=e2eScope.neonEndpoint+".c-2.sa-east-1.aws.neon.tech";
 return Object.freeze({PEOS_PREVIEW_BUILD_APPROVED_SHA:x.candidate,AGENCY_OPERATIONAL_APPROVED_SHA:x.candidate,AGENCY_RUNTIME_PROFILE:"permanent-preview",AGENCY_OPERATIONAL_API_ENABLED:"true",AGENCY_OPERATIONAL_BRANCH_ID:e2eScope.neonBranch,AGENCY_OPERATIONAL_ENDPOINT_ID:e2eScope.neonEndpoint,AGENCY_DB_HOST:host,AGENCY_OPERATIONAL_DB_HOST:host,APP_BASE_URL:"https://"+e2eScope.alias,AGENCY_OPERATIONAL_AUTHORIZATION_ISSUED_AT:authorization.issuedAt,AGENCY_OPERATIONAL_LEASE_EXPIRES_AT:authorization.expiresAt});
}
export function verifyE2EDeployment(d,x,authorization,now){
 need(d?.id===x.deployment&&d.projectId===e2eScope.project&&d.readyState==="READY"&&(d.target===null||d.target==="preview")&&d.meta?.githubCommitSha===x.candidate&&d.meta?.githubCommitRef==="preview"&&d.meta?.githubOrg==="alexoaraujo"&&d.meta?.githubRepo==="sistema-agenciador"&&Array.isArray(d.aliases)&&d.aliases.includes(e2eScope.alias),"E2E_DEPLOYMENT_REJECTED");
 const b=d.buildBindings,expected=expectedE2EBindings(x,authorization);
 need(exact(b,Object.keys(expected))&&Object.entries(expected).every(([k,v])=>b[k]===v),"E2E_BUILD_BINDING_REJECTED");
 need(Number.isFinite(now)&&time(authorization.issuedAt)<=now&&time(authorization.expiresAt)-now>600000&&time(authorization.expiresAt)-time(authorization.issuedAt)<=3600000,"E2E_BUILD_TIME_REJECTED");
 return Object.freeze({result:"PASS_E2E_DEPLOYMENT_SHAPE_ONLY",operationalAdmission:"NOT_ATTESTED"});
}
export function verifyBrowserReceipt(r){
 need(exact(r,["anonymous","nonOwner","owner","resources","nonOwnerLogout","ownerLogout","naturalSessionExpiry","temporaryUserCleanup","fixtureCleanup","audit","expiredApiDenied","finalDisabledDeployment"]),"BROWSER_RECEIPT_FIELDS_REJECTED");
 need(r.anonymous===401&&r.nonOwner===403&&r.owner===200&&r.nonOwnerLogout===401&&r.ownerLogout===401&&r.naturalSessionExpiry===401&&r.expiredApiDenied===503,"BROWSER_HTTP_REJECTED");
 need(exact(r.resources,resources)&&resources.every(k=>exact(r.resources[k],["anonymous","nonOwner","create","read","update","archiveOrCancel","audit"])&&r.resources[k].anonymous===401&&r.resources[k].nonOwner===403&&r.resources[k].create===201&&r.resources[k].read===200&&r.resources[k].update===200&&r.resources[k].archiveOrCancel===200&&r.resources[k].audit==="PASS"),"BROWSER_RESOURCES_REJECTED");
 need(r.temporaryUserCleanup==="PASS"&&r.fixtureCleanup==="PASS"&&r.audit==="PASS"&&r.finalDisabledDeployment==="PASS","BROWSER_CLEANUP_REJECTED");
 return Object.freeze({result:"PASS_E2E_RECEIPT_CONTRACT_ONLY",operationalAdmission:"NOT_ATTESTED",mergeAuthorized:false});
}
