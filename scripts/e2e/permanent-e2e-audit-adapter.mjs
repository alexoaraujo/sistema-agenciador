// Adaptador de contrato Node/Python; transporte injetado apenas para testes.
// Não cria subprocesso, não habilita CLI e não constitui autorização live.
import {isAbsolute,resolve,join} from "node:path";
import {e2eScope as s,resources,verifyE2EExecutor,verifyE2EAuthorization} from "./permanent-e2e-contract.mjs";
import {permanentNeonProfile} from "./permanent-neon-contract.mjs";
const profile=permanentNeonProfile("preview");
const KEY="PEOS_PERMANENT_E2E_AUTHORIZATION";
const need=v=>{if(!v)throw Error("AUDIT_ADAPTER_REJECTED")};
const exact=(o,keys)=>o&&typeof o==="object"&&!Array.isArray(o)&&JSON.stringify(Object.keys(o).sort())===JSON.stringify([...keys].sort());
const uuid=v=>typeof v==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
const imageId=v=>typeof v==="string"&&/^sha256:[a-f0-9]{64}$/.test(v);
function fixtureIds(ids){
 need(exact(ids,resources)&&resources.every(r=>uuid(ids[r]))&&new Set(Object.values(ids)).size===5);
 return Object.freeze(Object.fromEntries(resources.map(r=>[r,ids[r]])));
}
export function verifyAuditConnection(value){
 try{
  need(typeof value==="string"&&value.length<=8192&&!/[\u0000-\u0020\u007f\\#]/.test(value));
  const u=new URL(value),password=decodeURIComponent(u.password);
  const rawAuthority=value.split("://")[1]?.split("/")[0];
  need((u.protocol==="postgres:"||u.protocol==="postgresql:")&&rawAuthority?.endsWith("@"+profile.host)&&u.hostname===profile.host&&!u.port&&u.username==="agenciador_audit_login"&&u.pathname==="/"+profile.database&&password.length>0&&!/[\u0000-\u001f\u007f]/.test(password)&&[...u.searchParams].length===2&&u.searchParams.get("sslmode")==="verify-full"&&u.searchParams.get("channel_binding")==="require");
  return Object.freeze({result:"PASS_AUDIT_CONNECTION_FORMAT_ONLY"});
 }catch{throw Error("HOLD_AUDIT_CONNECTION_FORMAT")}
}
export function auditBridgeEnvironment(e,checkout,x){
 verifyE2EExecutor(e,checkout,x);
 need(typeof e.RUNNER_TEMP==="string"&&isAbsolute(e.RUNNER_TEMP)&&resolve(e.RUNNER_TEMP)===e.RUNNER_TEMP&&!/[\u0000-\u001f\u007f]/.test(e.RUNNER_TEMP));
 const env={PATH:"/usr/local/bin:/usr/bin:/bin",HOME:"/nonexistent",LANG:"C",LC_ALL:"C"};
 for(const k of ["GITHUB_REPOSITORY","GITHUB_EVENT_NAME","GITHUB_REF","GITHUB_WORKFLOW_REF","GITHUB_SHA","GITHUB_WORKFLOW_SHA","GITHUB_RUN_ID","GITHUB_RUN_ATTEMPT"])env[k]=e[k];
 env.PEOS_E2E_PRIVATE_DIR=join(e.RUNNER_TEMP,"peos-permanent-e2e-private-"+x.runId+"-"+x.attempt);
 return Object.freeze(env);
}
export function parseAuditBridgeReceipt(stdout,ids){
 try{
  const expected=fixtureIds(ids);
  need(typeof stdout==="string"&&Buffer.byteLength(stdout)<=65536);
  const r=JSON.parse(stdout);
  need(exact(r,["result","operationalAdmission","rows"])&&r.result==="PASS_AUDIT_TRANSPORT_COMPONENT_ONLY"&&r.operationalAdmission==="NOT_ATTESTED"&&Array.isArray(r.rows)&&r.rows.length===17);
  const used=new Set();
  for(const row of r.rows){
   need(exact(row,["id","entity_id","event_type","actor_subject","occurred_at"])&&Object.values(expected).includes(row.entity_id)&&typeof row.id==="string"&&/^[1-9][0-9]{0,18}$/.test(row.id)&&BigInt(row.id)<=9223372036854775807n&&!used.has(row.id));
   need(["event_type","actor_subject","occurred_at"].every(k=>typeof row[k]==="string"&&row[k].length>0&&row[k].length<=512));
   need(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/.test(row.occurred_at)&&Number.isFinite(Date.parse(row.occurred_at)));
   used.add(row.id);
  }
  return Object.freeze(r.rows.map(row=>Object.freeze({...row})));
 }catch{throw Error("HOLD_AUDIT_BRIDGE_RECEIPT")}
}
// Contrato para o auditRead do CRUD. O futuro executor deve fixar o
// transporte real e o guard autenticado, validar imagem selada e cleanup.
export function createAuditReader(e,checkout,x,image,{guard,transport,clock=Date.now}={}){
 const raw=e[KEY],url=e.PEOS_PERMANENT_AUDIT_DATABASE_URL;
 return async ids=>{
  try{
   const binding=()=>verifyE2EAuthorization(raw,e[KEY],x,clock());
   const env=auditBridgeEnvironment(e,checkout,x),expected=fixtureIds(ids);
   need(typeof guard==="function"&&typeof transport==="function"&&imageId(image)&&image===e.AGENCY_PG_IMAGE_ID);
   verifyAuditConnection(url);binding();
   await guard();binding();need(url===e.PEOS_PERMANENT_AUDIT_DATABASE_URL&&image===e.AGENCY_PG_IMAGE_ID);
   const input=JSON.stringify({purpose:"fixture-audit",image,url,ids:expected});
   need(Buffer.byteLength(input)<=16384);
   let receipt;
   try{receipt=await transport(Object.freeze({input,env}))}
   finally{await guard();binding();need(url===e.PEOS_PERMANENT_AUDIT_DATABASE_URL&&image===e.AGENCY_PG_IMAGE_ID)}
   return parseAuditBridgeReceipt(receipt,expected);
  }catch{throw Error("HOLD_PERMANENT_E2E_AUDIT_ADAPTER")}
 };
}
