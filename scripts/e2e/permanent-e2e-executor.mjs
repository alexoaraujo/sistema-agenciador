// Entrada main-only para pré-validação. Sem browser, SQL ou mutações.
// Não transforma PASS de configuração em admissão operacional.
import {spawnSync} from "node:child_process";
import {verifyE2EExecutor,verifyE2EAuthorization} from "./permanent-e2e-contract.mjs";
import {readE2EPrerequisites} from "./permanent-e2e-preflight.mjs";
const need=v=>{if(!v)throw Error("REJECTED")};
const sha=v=>typeof v==="string"&&/^[a-f0-9]{40}$/.test(v);
const digest=v=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
const dep=v=>typeof v==="string"&&/^dpl_[A-Za-z0-9]+$/.test(v);
const number=v=>typeof v==="string"&&/^[1-9][0-9]*$/.test(v)&&Number.isSafeInteger(Number(v));
export function e2eExecutorInputs(e){
 try{
  need(sha(e.APPROVED_MAIN_SHA)&&sha(e.CANDIDATE_SHA)&&dep(e.DEPLOYMENT_ID)&&dep(e.PROBE_DEPLOYMENT_ID)&&e.DEPLOYMENT_ID!==e.PROBE_DEPLOYMENT_ID&&digest(e.PROBE_RECEIPT_SHA256)&&digest(e.AUTH0_CLIENT_ID_SHA256));
  need([e.GITHUB_RUN_ID,e.GITHUB_RUN_ATTEMPT,e.PROBE_RUN_ID,e.PROBE_RUN_ATTEMPT].every(number)&&e.GITHUB_RUN_ID!==e.PROBE_RUN_ID);
  return Object.freeze({controller:e.APPROVED_MAIN_SHA,candidate:e.CANDIDATE_SHA,deployment:e.DEPLOYMENT_ID,probeDeployment:e.PROBE_DEPLOYMENT_ID,probeRunId:Number(e.PROBE_RUN_ID),probeAttempt:Number(e.PROBE_RUN_ATTEMPT),probeReceiptSha256:e.PROBE_RECEIPT_SHA256,runId:Number(e.GITHUB_RUN_ID),attempt:Number(e.GITHUB_RUN_ATTEMPT),auth0ClientIdSha256:e.AUTH0_CLIENT_ID_SHA256});
 }catch{throw Error("HOLD_E2E_EXECUTOR_INPUTS")}
}
function git(args){
 const r=spawnSync("/usr/bin/git",args,{env:{PATH:"/usr/bin:/bin",HOME:"/nonexistent",LANG:"C",LC_ALL:"C"},shell:false,encoding:"utf8",timeout:10000,maxBuffer:65536,stdio:["ignore","pipe","ignore"]});
 need(!r.error&&r.status===0&&r.signal===null&&typeof r.stdout==="string");
 return r.stdout.trim();
}
export function verifyPreparedE2EDispatch(e=process.env){
 try{
  const x=e2eExecutorInputs(e);
  const checkout=git(["rev-parse","HEAD"]);
  verifyE2EExecutor(e,checkout,x);
  need(git(["status","--porcelain","--untracked-files=all"])==="");
  return x;
 }catch{throw Error("HOLD_E2E_DISPATCH")}
}
export async function runPreparedE2EPreflight(e=process.env){
 try{
  const x=verifyPreparedE2EDispatch(e);
  verifyE2EAuthorization(e.PEOS_PERMANENT_E2E_AUTHORIZATION,e.PEOS_PERMANENT_E2E_AUTHORIZATION,x,Date.now());
  const result=await readE2EPrerequisites(e,x.controller,x);
  need(result.result==="PASS_E2E_PREREQUISITES_CONFIGURATION_ONLY"&&result.operationalAdmission==="NOT_ATTESTED"&&result.liveExecutionAuthorized===false);
  return Object.freeze({result:"PASS_E2E_PROTECTED_CONFIGURATION_ONLY",operationalAdmission:"NOT_ATTESTED",liveExecutionAuthorized:false});
 }catch{throw Error("HOLD_E2E_PROTECTED_CONFIGURATION")}
}
