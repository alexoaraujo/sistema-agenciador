// Recibo de Probe; não constitui admissão. O digest é externo aos bytes.
import {createHash} from "node:crypto";
import {mkdir,writeFile,appendFile,realpath} from "node:fs/promises";
import {join,isAbsolute,resolve} from "node:path";
import {execFileSync} from "node:child_process";
import {scope,verifyExecutor} from "./permanent-probe-admission.mjs";
import {executorInputs} from "./permanent-probe-executor.mjs";
import {verifyProbePrerequisite} from "./permanent-e2e-contract.mjs";
const need=(v,code)=>{if(!v)throw Error(code)};
const sha=v=>typeof v==="string"&&/^[a-f0-9]{40}$/.test(v);
const digest=v=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
const id=v=>Number.isSafeInteger(v)&&v>0;
const dep=v=>typeof v==="string"&&/^dpl_[A-Za-z0-9]+$/.test(v);
const hash=b=>createHash("sha256").update(b).digest("hex");
const canonical=o=>JSON.stringify(Object.fromEntries(Object.keys(o).sort().map(k=>[k,o[k]])));
const iso=v=>typeof v==="string"&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(Date.parse(v)).toISOString()===v.replace("Z",".000Z")?Date.parse(v):NaN;
const shared=Object.freeze(Object.fromEntries(["repository","project","alias","neonProject","neonBranch","neonEndpoint","database"].map(k=>[k,scope[k]])));
export const artifactName=(run,attempt)=>{need(id(run)&&id(attempt),"RUN_REJECTED");return "peos-permanent-probe-receipt-"+run+"-"+attempt};

export function buildProbeReceipt(e,checkout,expected,now){
 verifyExecutor(e,checkout,expected);
 need(sha(expected.candidate)&&dep(expected.deployment)&&e.PROBE_OUTCOME==="success"&&e.CLEANUP_OUTCOME==="success"&&Number.isFinite(now),"PROBE_RECEIPT_REJECTED");
 const completedAt=new Date(Math.floor(now/1000)*1000).toISOString().replace(".000Z","Z");
 const r={version:1,purpose:"permanent-preview-probe-read-only",result:"PASS_PERMANENT_PREVIEW_PROBE_ONLY_NOT_ADMISSION",operationalAdmission:"NOT_ATTESTED",controller:expected.controller,candidate:expected.candidate,deployment:expected.deployment,runId:expected.runId,attempt:expected.attempt,completedAt,cleanup:"PASS",...shared};
 const bytes=Buffer.from(canonical(r)+"\n","utf8");
 return {bytes,sha256:hash(bytes)};
}
export async function emitProbeReceipt(e=process.env){
 try{
  const x=executorInputs(e);
  const checkout=execFileSync("/usr/bin/git",["rev-parse","HEAD"],{encoding:"utf8",stdio:["ignore","pipe","ignore"]}).trim();
  need(typeof e.RUNNER_TEMP==="string"&&isAbsolute(e.RUNNER_TEMP)&&resolve(e.RUNNER_TEMP)===e.RUNNER_TEMP&&await realpath(e.RUNNER_TEMP)===e.RUNNER_TEMP,"RECEIPT_DIRECTORY_REJECTED");
  const r=buildProbeReceipt(e,checkout,x,Date.now());
  const path=join(e.RUNNER_TEMP,"peos-permanent-probe-receipt");
  await mkdir(path,{mode:0o700});
  await writeFile(join(path,"receipt.json"),r.bytes,{mode:0o600,flag:"wx"});
  need(typeof e.GITHUB_OUTPUT==="string"&&isAbsolute(e.GITHUB_OUTPUT),"OUTPUT_REJECTED");
  await appendFile(e.GITHUB_OUTPUT,"receipt_sha256="+r.sha256+"\n");
  console.log("PASS_PERMANENT_PROBE_RECEIPT_SEALED "+r.sha256);
 }catch{throw Error("HOLD_PERMANENT_PROBE_RECEIPT")}
}
const success=j=>j?.status==="completed"&&j.conclusion==="success";
const exactOne=(list,key,value)=>{const found=list.filter(x=>x?.[key]===value);need(found.length===1,"EVIDENCE_INVENTORY_REJECTED");return found[0]};

export function verifyReceiptMetadata(m,x,now){
 const run=m?.run, jobs=m?.jobs, arts=m?.artifacts;
 need(id(x?.probeRunId)&&id(x.probeAttempt)&&sha(x.controller)&&sha(x.candidate)&&digest(x.probeReceiptSha256)&&dep(x.probeDeployment),"INPUT_REJECTED");
 need(run?.id===x.probeRunId&&run.run_attempt===x.probeAttempt&&run.event==="workflow_dispatch"&&run.head_branch==="main"&&run.head_sha===x.controller&&run.path===scope.workflow&&run.repository?.full_name===scope.repository&&run.head_repository?.full_name===scope.repository&&id(run.repository.id)&&run.head_repository.id===run.repository.id&&success(run),"PROBE_RUN_REJECTED");
 need(jobs?.total_count===3&&Array.isArray(jobs.jobs)&&jobs.jobs.length===3,"PROBE_JOBS_REJECTED");
 for(const name of ["contract","audit","protected-probe"]){
  const j=exactOne(jobs.jobs,"name",name);
  need(id(j.id)&&j.run_id===x.probeRunId&&j.run_attempt===x.probeAttempt&&j.head_sha===x.controller&&success(j),"PROBE_JOB_REJECTED");
 }
 const j=exactOne(jobs.jobs,"name","protected-probe");
 need(Array.isArray(j.steps),"PROBE_STEPS_REJECTED");
 for(const name of ["Validate native protection and exact readback before SQL credentials","Verify sealed toolchain and load audited image without provider credentials","Protected read-only runtime and advisory lock Probe","Independently clean only this run and attempt","Seal Probe receipt after successful cleanup","Upload immutable Probe receipt"]){
  need(success(exactOne(j.steps,"name",name)),"PROBE_STEP_REJECTED");
 }
 const s=exactOne(j.steps,"name","Seal Probe receipt after successful cleanup");
 const cleanup=exactOne(j.steps,"name","Independently clean only this run and attempt");
 const upload=exactOne(j.steps,"name","Upload immutable Probe receipt");
 const lo=iso(s.started_at),hi=iso(s.completed_at),finished=iso(j.completed_at);
 need(Number.isFinite(now)&&iso(cleanup.completed_at)<=lo&&lo<=hi&&hi<=iso(upload.started_at)&&iso(upload.completed_at)<=finished&&finished<=now&&now-finished<=3600000,"PROBE_STEP_TIME_REJECTED");
 const name=artifactName(x.probeRunId,x.probeAttempt);
 // A consulta de artefatos pode incluir a toolchain e tentativas anteriores,
 // mas deve conter exatamente um recibo com o nome exato, sem paginação.
 need(Array.isArray(arts?.artifacts)&&arts.total_count===arts.artifacts.length&&arts.total_count<=100,"ARTIFACT_LIST_REJECTED");
 const art=exactOne(arts.artifacts,"name",name),a=art.workflow_run;
 need(id(art.id)&&art.expired===false&&Number.isSafeInteger(art.size_in_bytes)&&art.size_in_bytes>0&&art.size_in_bytes<=65536&&/^sha256:[a-f0-9]{64}$/.test(art.digest??"")&&a?.id===x.probeRunId&&a.repository_id===run.repository.id&&a.head_repository_id===run.repository.id&&a.head_branch==="main"&&a.head_sha===x.controller&&iso(art.created_at)>=hi&&iso(art.created_at)<=finished&&iso(art.expires_at)>now,"PROBE_ARTIFACT_REJECTED");
 return Object.freeze({artifactId:art.id,archiveDigest:art.digest,archiveSize:art.size_in_bytes,sealStartedAt:s.started_at,sealCompletedAt:s.completed_at});
}
export function verifyRecoveredProbeReceipt(bytes,metadata,x,now){
 need(Buffer.isBuffer(bytes)&&bytes.length>0&&bytes.length<=4096&&hash(bytes)===x.probeReceiptSha256,"RECEIPT_DIGEST_REJECTED");
 let r;try{r=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes))}catch{throw Error("RECEIPT_JSON_REJECTED")}
 need(r&&typeof r==="object"&&!Array.isArray(r)&&!Object.hasOwn(r,"receiptSha256")&&bytes.equals(Buffer.from(canonical(r)+"\n")),"RECEIPT_CANONICAL_REJECTED");
 need(iso(r.completedAt)>=iso(metadata.sealStartedAt)&&iso(r.completedAt)<=iso(metadata.sealCompletedAt),"RECEIPT_TIME_REJECTED");
 verifyProbePrerequisite({...r,receiptSha256:x.probeReceiptSha256},x,now);
 return Object.freeze({result:"PASS_PROBE_RECEIPT_RECOVERY_CONTRACT_ONLY",operationalAdmission:"NOT_ATTESTED",artifactId:metadata.artifactId});
}

// Readback autenticado de metadados, sem seguir redirects ou retornar tokens.
// A futura integração E2E deve usar o ID exato para baixar o artefato, verificar
// o digest do ZIP (separado do digest do JSON) e extrair somente receipt.json.
export async function readProbeReceiptMetadata(token,x,{fetcher=fetch,clock=Date.now}={}){
 try{
  need(typeof token==="string"&&token.length>0&&token.length<=8192&&!/\s|[\u0000-\u001f\u007f]/.test(token)&&id(x?.probeRunId)&&id(x.probeAttempt),"INPUT_REJECTED");
  const base="https://api.github.com/repos/"+scope.repository+"/actions/runs/"+x.probeRunId;
  const get=async suffix=>{
   const r=await fetcher(base+suffix,{method:"GET",headers:{Authorization:"Bearer "+token,Accept:"application/vnd.github+json","Cache-Control":"no-cache"},redirect:"error",cache:"no-store",signal:AbortSignal.timeout(15000)});
   need(r?.status===200&&!r.redirected&&/^application\/(?:json|[a-z0-9.+-]+\+json)(?:\s*;|$)/i.test(r.headers?.get("content-type")??"")&&!r.headers.get("link")?.includes('rel="next"'),"READBACK_REJECTED");
   const reader=r.body.getReader(),chunks=[];let size=0;
   try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;need(size<=1024*1024,"READBACK_SIZE_REJECTED");chunks.push(value)}}finally{try{await reader.cancel()}catch{}reader.releaseLock()}
   return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(chunks)));
  };
  const attempt="/attempts/"+x.probeAttempt;
  const snapshot=async()=>{const [run,jobs,artifacts]=await Promise.all([get(attempt),get(attempt+"/jobs?per_page=100"),get("/artifacts?per_page=100")]);return verifyReceiptMetadata({run,jobs,artifacts},x,clock())};
  const a=await snapshot(),b=await snapshot();need(canonical(a)===canonical(b),"RECEIPT_METADATA_CHANGED");
  return b;
 }catch{throw Error("HOLD_PROBE_RECEIPT_METADATA")}
}
