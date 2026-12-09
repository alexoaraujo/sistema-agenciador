// Transporte concreto apenas para o contrato offline; não é auditRead live.
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {auditBridgeEnvironment} from "./permanent-e2e-audit-adapter.mjs";
import {e2eScope as s,resources} from "./permanent-e2e-contract.mjs";
const ROOT=fileURLToPath(new URL("../../",import.meta.url));
const BRIDGE=fileURLToPath(new URL("../validation/peos-permanent-e2e-audit-bridge.py",import.meta.url));
const need=v=>{if(!v)throw Error("REJECTED")};
const receipt=Object.freeze({result:"PASS_AUDIT_SUBPROCESS_CONTRACT_ONLY",operationalAdmission:"NOT_ATTESTED",liveExecutionAuthorized:false});
// Gera exclusivamente dados sintéticos. Nunca recebe URL real ou IDs de fixtures.
export function checkAuditSubprocessContract(e,checkout,x){
 try{
  const env=auditBridgeEnvironment(e,checkout,x);
  const url="postgresql://agenciador_audit_login:synthetic@"+s.neonEndpoint+".c-2.sa-east-1.aws.neon.tech/"+s.database+"?sslmode=verify-full&channel_binding=require";
  const ids=Object.fromEntries(resources.map((r,i)=>[r,"00000000-0000-4000-8000-"+String(i+1).padStart(12,"0")]));
  const input=JSON.stringify({purpose:"fixture-audit",image:"sha256:"+"a".repeat(64),url,ids});
  need(Buffer.byteLength(input)<=16384);
  const child=spawnSync("/usr/bin/python3",["-I","-B",BRIDGE,"--contract-only"],{cwd:ROOT,env,input,encoding:"utf8",shell:false,windowsHide:true,timeout:10000,maxBuffer:4096,stdio:["pipe","pipe","ignore"]});
  need(!child.error&&child.status===0&&child.signal===null&&typeof child.stdout==="string");
  const v=JSON.parse(child.stdout);
  need(v&&Object.keys(v).sort().join(",")==="liveExecutionAuthorized,operationalAdmission,result"&&Object.entries(receipt).every(([k,value])=>v[k]===value));
  return receipt;
 }catch{throw Error("HOLD_AUDIT_SUBPROCESS_CONTRACT")}
}
