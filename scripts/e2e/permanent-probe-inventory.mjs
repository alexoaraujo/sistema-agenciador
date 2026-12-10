// Inventário de metadados apenas. Não solicitar nem emitir valores sensíveis.
import {scope} from "./permanent-probe-admission.mjs";
const need=(v,code)=>{if(!v)throw Error(code)};
const host=scope.neonEndpoint+".c-2.sa-east-1.aws.neon.tech";
const sensitive=["DATABASE_URL","AUTH0_CLIENT_ID","AUTH0_CLIENT_SECRET","AUTH0_SECRET"];
export function verifyProbeInventory(data,candidate){
 need(typeof candidate==="string"&&/^[a-f0-9]{40}$/.test(candidate),"BUILD_SHA_REJECTED");
 need(Array.isArray(data?.envs)&&!data.pagination?.next&&!data.pagination?.cursor,"INVENTORY_REJECTED");
 const vars=data.envs;
 const required={
  PEOS_PREVIEW_BUILD_APPROVED_SHA:candidate,
  APP_BASE_URL:"https://"+scope.alias,
  AGENCY_RUNTIME_PROFILE:"permanent-preview",
  AGENCY_OPERATIONAL_API_ENABLED:"false",
  AGENCY_OPERATIONAL_BRANCH_ID:scope.neonBranch,
  AGENCY_OPERATIONAL_ENDPOINT_ID:scope.neonEndpoint,
  AGENCY_DB_HOST:host,AGENCY_OPERATIONAL_DB_HOST:host
 };
 const auth=["AUTH0_DOMAIN","AUTH0_ISSUER","AGENCY_OWNER_SUB"];
 const keys=[...Object.keys(required),...sensitive,...auth];
 const selected=k=>{
  const rows=vars.filter(x=>x?.key===k&&x.gitBranch==="preview");
  need(rows.length===1&&Array.isArray(rows[0].target)&&rows[0].target.length===1&&rows[0].target[0]==="preview","VARIABLE_SCOPE_REJECTED");
  // Vercel documenta que o valor branch-specific prevalece sobre o Preview genérico.
  // Preservar fallback genérico para outras branches, mas exigir escopo Preview-only
  // e mesmo tipo quando existir; nunca aceitar escopo ausente/misto ou duplicado.
  const fallbacks=vars.filter(x=>x?.key===k&&!x.gitBranch);
  need(fallbacks.every(x=>Array.isArray(x.target)&&x.target.length>0),"GENERIC_SCOPE_REJECTED");
  const previewFallbacks=fallbacks.filter(x=>x.target.includes("preview"));
  need(previewFallbacks.length<=1&&previewFallbacks.every(x=>x.target.length===1&&x.target[0]==="preview"&&x.type===rows[0].type),"GENERIC_PREVIEW_BINDING_REJECTED");
  return rows[0];
 };
 for(const k of keys)selected(k);
 for(const [k,v] of Object.entries(required))need(selected(k).type==="plain"&&selected(k).value===v,"VARIABLE_VALUE_REJECTED");
 for(const k of sensitive)need(selected(k).type==="sensitive","SENSITIVE_TYPE_REJECTED");
 for(const k of auth)need(selected(k).type==="plain"&&typeof selected(k).value==="string"&&selected(k).value.length>0&&selected(k).value===selected(k).value.trim()&&!/[\u0000-\u001f\u007f]/.test(selected(k).value),"AUTH0_BINDING_REJECTED");
 const domain=selected("AUTH0_DOMAIN").value;
 need(/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*\.auth0\.com$/.test(domain)&&selected("AUTH0_ISSUER").value==="https://"+domain+"/","AUTH0_ISSUER_REJECTED");
 // O inventário corrente não atesta os valores embutidos em deployment imutável.
 // A emissão/associação de evidência de build e os controles do painel permanecem gates.
 return Object.freeze({result:"PASS_PERMANENT_PROBE_INVENTORY_METADATA_ONLY",operationalAdmission:"NOT_ATTESTED"});
}
