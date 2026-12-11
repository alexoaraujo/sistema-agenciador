// Transporte interno. O entrypoint direto Python continua bloqueado.
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {lstat,realpath} from "node:fs/promises";
import {join} from "node:path";
import {verifySealedToolchain} from "./permanent-probe-orchestration.mjs";
import {createAuditReader,auditBridgeEnvironment} from "./permanent-e2e-audit-adapter.mjs";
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

// Launcher fixo, sem código ou argumentos fornecidos pelo operador.
// Somente o factory abaixo pode ligar o adaptador ao leitor SQL.
const LAUNCHER="import importlib.util,sys,json,os\np=sys.argv[1]\ns=importlib.util.spec_from_file_location('audit_bridge',p)\nm=importlib.util.module_from_spec(s)\ns.loader.exec_module(m)\ntry:\n r=m.execute(sys.stdin.buffer.read(m.LIMIT+1),os.environ)\n print(json.dumps(r,separators=(',',':')))\nexcept Exception:\n sys.exit(1)";
function docker(args){
 const r=spawnSync("/usr/bin/docker",["--host","unix:///var/run/docker.sock",...args],{env:{PATH:"/usr/bin:/bin",HOME:"/nonexistent",LANG:"C",LC_ALL:"C"},encoding:"utf8",shell:false,timeout:15000,maxBuffer:16384,stdio:["ignore","pipe","ignore"]});
 need(!r.error&&r.status===0&&r.signal===null&&typeof r.stdout==="string");return r.stdout.trim();
}
async function privateDirectory(path){
 const st=await lstat(path);need(await realpath(path)===path&&st.isDirectory()&&!st.isSymbolicLink()&&st.uid===process.getuid()&&(st.mode&0o7777)===0o700);
}
export async function createPreparedAuditReader(e,checkout,x,{guard,clock=Date.now}={}){
 try{
  need(typeof guard==="function");
  const env=auditBridgeEnvironment(e,checkout,x);
  await guard();
  await privateDirectory(env.PEOS_E2E_PRIVATE_DIR);
  const directory=join(e.RUNNER_TEMP,"peos-permanent-e2e-toolchain");
  await privateDirectory(directory);
  const sealed=await verifySealedToolchain(directory,e,x);
  const image=sealed.image;
  need(image===e.AGENCY_PG_IMAGE_ID);
  const inspect=()=>need(docker(["image","inspect","--format","{{.Id}} {{.Os}}/{{.Architecture}}",image])===image+" linux/amd64");
  inspect();await guard();
  const transport=async ({input,env:childEnv})=>{
   try{
    need(JSON.stringify(childEnv)===JSON.stringify(env)&&typeof input==="string"&&Buffer.byteLength(input)<=16384);
    await guard();await privateDirectory(env.PEOS_E2E_PRIVATE_DIR);inspect();
    const child=spawnSync("/usr/bin/python3",["-I","-B","-c",LAUNCHER,BRIDGE],{cwd:ROOT,env,input,encoding:"utf8",shell:false,windowsHide:true,timeout:90000,maxBuffer:65536,stdio:["pipe","pipe","ignore"]});
    need(!child.error&&child.status===0&&child.signal===null&&typeof child.stdout==="string");
    inspect();await guard();return child.stdout;
   }catch{throw Error("HOLD_AUDIT_PROTECTED_SUBPROCESS")}
  };
  // Cleanup de containers órfãos é responsabilidade do job independente,
  // inclusive após timeout do processo Python. Nenhum recibo final aqui.
  return createAuditReader(e,checkout,x,image,{guard,transport,clock});
 }catch{throw Error("HOLD_PREPARED_AUDIT_READER")}
}
