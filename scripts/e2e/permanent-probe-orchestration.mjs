// Orquestração em preparação: sem CLI, workflow, shell ou transporte SQL próprio.
// Adaptadores obrigatórios; o futuro executor protegido deve fornecer os adaptadores revisados.
import {createHash} from "node:crypto";
import {constants} from "node:fs";
import {open,readdir,lstat} from "node:fs/promises";
import {join} from "node:path";
import {scope,verifyExecutor,verifyAuthorization,verifyConnection} from "./permanent-probe-admission.mjs";

const NAMES=["age","age-keygen","pg19.tar"];
const KEY="PEOS_PERMANENT_PROBE_AUTHORIZATION";
const need=(v,code)=>{if(!v)throw Error(code)};
const digest=v=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
const imageId=v=>typeof v==="string"&&/^sha256:[a-f0-9]{64}$/.test(v);
const exact=(o,keys)=>o&&typeof o==="object"&&!Array.isArray(o)&&JSON.stringify(Object.keys(o).sort())===JSON.stringify([...keys].sort());
const canonical=o=>JSON.stringify(Object.fromEntries(Object.keys(o).sort().map(k=>[k,o[k]])));

async function fingerprint(path,maxBytes,keep=false){
 const fd=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW);
 try{
  const before=await fd.stat({bigint:true});
  need(before.isFile()&&before.nlink===1n&&before.size>0n&&before.size<=BigInt(maxBytes),"ARTIFACT_FILE_REJECTED");
  const hash=createHash("sha256"),chunks=[];
  let size=0;
  for await(const chunk of fd.createReadStream({autoClose:false})){
   size+=chunk.length;need(size<=maxBytes,"ARTIFACT_SIZE_REJECTED");
   hash.update(chunk);if(keep)chunks.push(chunk);
  }
  const after=await fd.stat({bigint:true});
  need(BigInt(size)===before.size&&after.size===before.size&&after.ino===before.ino&&after.dev===before.dev&&after.mtimeNs===before.mtimeNs&&after.ctimeNs===before.ctimeNs,"ARTIFACT_CHANGED");
  return {sha:hash.digest("hex"),body:keep?Buffer.concat(chunks):undefined};
 }finally{await fd.close()}
}

// Compatível com agency-toolchain-handoff.py: exige o SHA vindo do job de auditoria,
// não aceita um manifesto autodeclarado. Não carrega nem executa a imagem.
export async function verifySealedToolchain(directory,e,expected){
 try{
  const root=await lstat(directory);
  need(root.isDirectory()&&!root.isSymbolicLink(),"ARTIFACT_DIRECTORY_REJECTED");
  need(digest(e.AGENCY_TOOLCHAIN_MANIFEST_SHA),"MANIFEST_FINGERPRINT_REJECTED");
  need(JSON.stringify((await readdir(directory)).sort())===JSON.stringify([...NAMES,"manifest.json"].sort()),"ARTIFACT_INVENTORY_REJECTED");
  const f=await fingerprint(join(directory,"manifest.json"),16384,true);
  need(f.sha===e.AGENCY_TOOLCHAIN_MANIFEST_SHA,"MANIFEST_FINGERPRINT_REJECTED");
  const m=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(f.body));
  need(exact(m,["context","image_id","files"])&&exact(m.context,["GITHUB_REPOSITORY","GITHUB_SHA","GITHUB_RUN_ID","GITHUB_RUN_ATTEMPT"])&&exact(m.files,NAMES)&&imageId(m.image_id),"MANIFEST_REJECTED");
  const c={GITHUB_REPOSITORY:scope.repository,GITHUB_SHA:expected.controller,GITHUB_RUN_ID:String(expected.runId),GITHUB_RUN_ATTEMPT:String(expected.attempt)};
  need(canonical(m.context)===canonical(c)&&Object.entries(c).every(([k,v])=>e[k]===v),"TOOLCHAIN_CONTEXT_REJECTED");
  for(const name of NAMES){
   need(digest(m.files[name]),"ARTIFACT_DIGEST_REJECTED");
   const limit=name==="pg19.tar"?4*1024**3:128*1024**2;
   need((await fingerprint(join(directory,name),limit)).sha===m.files[name],"ARTIFACT_FINGERPRINT_REJECTED");
  }
  need(JSON.stringify((await readdir(directory)).sort())===JSON.stringify([...NAMES,"manifest.json"].sort()),"ARTIFACT_INVENTORY_REJECTED");
  return Object.freeze({image:m.image_id,manifestSha:f.sha});
 }catch{throw Error("HOLD_PERMANENT_TOOLCHAIN")}
}
const receipt=(value,result)=>exact(value,["result","operationalAdmission","liveExecutionAuthorized"])&&value.result===result&&value.operationalAdmission==="NOT_ATTESTED"&&value.liveExecutionAuthorized===false;
const sqlReceipt=(value,result)=>exact(value,["result","operationalAdmission"])&&value.result===result&&value.operationalAdmission==="NOT_ATTESTED";

// A injeção é usada apenas em testes offline nesta etapa. O futuro wrapper live
// deve fixar implementações de readback, inspeção Docker e cliente PG19 e nunca
// interpretar callbacks ou resultados fornecidos pelo usuário.
export async function orchestratePermanentProbe(e,checkout,expected,directory,adapters,{clock=Date.now}={}){
 try{
  verifyExecutor(e,checkout,expected);
  const raw=e[KEY];
  const binding=()=>verifyAuthorization(raw,e[KEY],expected,clock());
  const operationBudget=()=>need(Date.parse(binding().expiresAt)-clock()>6*60_000,"OPERATION_BUDGET_REJECTED");
  binding();
  const runtime=e.PEOS_PERMANENT_RUNTIME_DATABASE_URL,concurrency=e.PEOS_PERMANENT_CONCURRENCY_DATABASE_URL??runtime;
  need(typeof runtime==="string"&&concurrency===runtime,"CONCURRENCY_CREDENTIAL_REUSE_REJECTED");
  verifyConnection("runtime",runtime);verifyConnection("concurrency",concurrency);
  need(["readback","inspectImage","runtimeCatalog","concurrencyCheck"].every(k=>typeof adapters?.[k]==="function"),"ADAPTERS_REJECTED");
  const toolchain=await verifySealedToolchain(directory,e,expected);
  const guard=async()=>{
   binding();
   need(receipt(await adapters.readback(e,checkout,expected),"PASS_PERMANENT_PROBE_TRANSPORT_READBACK_ONLY"),"READBACK_REJECTED");
   binding();
   need(await adapters.inspectImage(toolchain.image)===toolchain.image+" linux/amd64","IMAGE_REJECTED");
   binding();
  };
  await guard();
  operationBudget();
  try {
   need(sqlReceipt(await adapters.runtimeCatalog(toolchain.image,runtime),"PERMANENT_RUNTIME_CATALOG_CHECK_ONLY"),"RUNTIME_REJECTED");
  } finally {await guard()}
  await guard();
  operationBudget();
  try {
   need(sqlReceipt(await adapters.concurrencyCheck(toolchain.image,concurrency),"PERMANENT_ADVISORY_LOCK_CHECK_ONLY"),"CONCURRENCY_REJECTED");
  } finally {await guard()}
  binding();
  return Object.freeze({result:"PASS_PERMANENT_PROBE_ORCHESTRATION_CONTRACT_ONLY",operationalAdmission:"NOT_ATTESTED",liveExecutionAuthorized:false});
 }catch{throw Error("HOLD_PERMANENT_PROBE_ORCHESTRATION")}
}
