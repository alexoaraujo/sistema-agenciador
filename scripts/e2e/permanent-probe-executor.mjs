// Adaptadores concretos, ainda sem workflow_dispatch instalado e sem CLI live.
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {isAbsolute,join,resolve} from "node:path";
import {realpath} from "node:fs/promises";
import {scope,verifyExecutor,verifyAuthorization,verifyConnection} from "./permanent-probe-admission.mjs";
import {readPermanentProbe} from "./permanent-probe-readback.mjs";
import {orchestratePermanentProbe} from "./permanent-probe-orchestration.mjs";

const ROOT=fileURLToPath(new URL("../../",import.meta.url));
const BRIDGE=fileURLToPath(new URL("../validation/peos-permanent-preview-bridge.py",import.meta.url));
const KEY="PEOS_PERMANENT_PROBE_AUTHORIZATION";
const need=(ok,code)=>{if(!ok)throw Error(code)};
const sha=v=>typeof v==="string"&&/^[a-f0-9]{40}$/.test(v);
const imageId=v=>typeof v==="string"&&/^sha256:[a-f0-9]{64}$/.test(v);
const runNumber=v=>typeof v==="string"&&/^[1-9][0-9]*$/.test(v)&&Number.isSafeInteger(Number(v));
const childBase=()=>({PATH:"/usr/local/bin:/usr/bin:/bin",HOME:"/nonexistent",LANG:"C",LC_ALL:"C"});

export function executorInputs(e){
 need(sha(e?.APPROVED_MAIN_SHA)&&sha(e.CANDIDATE_SHA)&&/^dpl_[A-Za-z0-9]+$/.test(e.DEPLOYMENT_ID??"")&&runNumber(e.GITHUB_RUN_ID)&&runNumber(e.GITHUB_RUN_ATTEMPT),"INPUT_REJECTED");
 return Object.freeze({controller:e.APPROVED_MAIN_SHA,candidate:e.CANDIDATE_SHA,deployment:e.DEPLOYMENT_ID,runId:Number(e.GITHUB_RUN_ID),attempt:Number(e.GITHUB_RUN_ATTEMPT)});
}
export function bridgeEnvironment(e){
 const result=childBase();
 for(const k of ["GITHUB_REPOSITORY","GITHUB_EVENT_NAME","GITHUB_REF","GITHUB_WORKFLOW_REF","GITHUB_SHA","GITHUB_WORKFLOW_SHA","GITHUB_RUN_ID","GITHUB_RUN_ATTEMPT"]){
  need(typeof e[k]==="string"&&e[k].length<=1024&&!/[\u0000-\u001f\u007f]/.test(e[k]),"CONTEXT_REJECTED");result[k]=e[k];
 }
 if(e.RUNNER_TEMP!==undefined){
  need(typeof e.RUNNER_TEMP==="string"&&isAbsolute(e.RUNNER_TEMP)&&resolve(e.RUNNER_TEMP)===e.RUNNER_TEMP&&runNumber(e.GITHUB_RUN_ID)&&runNumber(e.GITHUB_RUN_ATTEMPT),"PRIVATE_PATH_REJECTED");
  result.PEOS_PROBE_PRIVATE_DIR=join(e.RUNNER_TEMP,"peos-permanent-probe-private-"+e.GITHUB_RUN_ID+"-"+e.GITHUB_RUN_ATTEMPT);
 }
 return result;
}
export function parseBridgeReceipt(stdout,purpose){
 try{
  const marker={runtime:"PERMANENT_RUNTIME_CATALOG_CHECK_ONLY",concurrency:"PERMANENT_ADVISORY_LOCK_CHECK_ONLY"};
  need(Object.hasOwn(marker,purpose)&&typeof stdout==="string"&&Buffer.byteLength(stdout)<=4096,"RECEIPT_REJECTED");
  const r=JSON.parse(stdout);
  need(r&&Object.keys(r).sort().join(",")==="operationalAdmission,result"&&r.result===marker[purpose]&&r.operationalAdmission==="NOT_ATTESTED","RECEIPT_REJECTED");
  return Object.freeze({result:r.result,operationalAdmission:r.operationalAdmission});
 }catch{throw Error("HOLD_PERMANENT_BRIDGE_RECEIPT")}
}
function processResult(command,args,options){
 const r=spawnSync(command,args,{cwd:ROOT,encoding:"utf8",shell:false,windowsHide:true,timeout:15000,maxBuffer:4096,stdio:["pipe","pipe","ignore"],env:childBase(),...options});
 need(!r.error&&r.status===0&&r.signal===null&&typeof r.stdout==="string","CHILD_REJECTED");
 return r.stdout;
}
function inspectImage(image,loadedImage){
 need(imageId(image)&&image===loadedImage,"IMAGE_REJECTED");
 const observed=processResult("/usr/bin/docker",["--host","unix:///var/run/docker.sock","image","inspect","--format","{{.Id}} {{.Os}}/{{.Architecture}}",image]).trim();
 need(observed===image+" linux/amd64","IMAGE_REJECTED");return observed;
}
function bridge(e,purpose,image,url){
 verifyConnection(purpose,url);
 need(imageId(image)&&image===e.AGENCY_PG_IMAGE_ID,"IMAGE_REJECTED");
 // Credenciais exclusivamente pelo stdin; não usar argumentos, env, arquivo de
 // saída, stderr ou texto de exceção para transportar a URL.
 const input=JSON.stringify({purpose,image,url});
 need(Buffer.byteLength(input)<=16384,"INPUT_SIZE_REJECTED");
 return parseBridgeReceipt(processResult("/usr/bin/python3",["-I","-B",BRIDGE],{env:bridgeEnvironment(e),input,timeout:240000}),purpose);
}

// Não oferece CLI; só o futuro workflow protegido poderá ligar este módulo.
// O controlador não recebe callbacks do operador nem autoriza publicação.
export async function runPreparedPermanentProbe(e=process.env){
 try{
  const expected=executorInputs(e);
  const checkout=processResult("/usr/bin/git",["rev-parse","HEAD"]).trim();
  verifyExecutor(e,checkout,expected);
  verifyAuthorization(e[KEY],e[KEY],expected,Date.now());
  need(processResult("/usr/bin/git",["status","--porcelain","--untracked-files=all"]).trim()==="","CHECKOUT_DIRTY");
  need(typeof e.RUNNER_TEMP==="string"&&isAbsolute(e.RUNNER_TEMP)&&resolve(e.RUNNER_TEMP)===e.RUNNER_TEMP,"RUNNER_TEMP_REJECTED");
  const directory=join(e.RUNNER_TEMP,"peos-permanent-probe-toolchain");
  need(await realpath(directory)===directory,"TOOLCHAIN_PATH_REJECTED");
  const privateDir=bridgeEnvironment(e).PEOS_PROBE_PRIVATE_DIR;
  need(await realpath(privateDir)===privateDir,"PRIVATE_PATH_REJECTED");
  const adapters=Object.freeze({
   readback:readPermanentProbe,
   inspectImage:image=>inspectImage(image,e.AGENCY_PG_IMAGE_ID),
   runtimeCatalog:(image,url)=>bridge(e,"runtime",image,url),
   concurrencyCheck:(image,url)=>bridge(e,"concurrency",image,url)
  });
  const r=await orchestratePermanentProbe(e,checkout,expected,directory,adapters);
  need(r.result==="PASS_PERMANENT_PROBE_ORCHESTRATION_CONTRACT_ONLY"&&r.operationalAdmission==="NOT_ATTESTED","ORCHESTRATION_REJECTED");
  return Object.freeze({result:"PASS_PERMANENT_PROBE_COMPONENTS_ONLY",operationalAdmission:"NOT_ATTESTED",liveExecutionAuthorized:false});
 }catch{throw Error("HOLD_PERMANENT_PROBE_EXECUTOR")}
}
