import {test} from "node:test";
import assert from "node:assert/strict";
import {scope} from "../scripts/e2e/permanent-probe-admission.mjs";
import {buildProbeReceipt,verifyReceiptMetadata,verifyRecoveredProbeReceipt,readProbeReceiptMetadata,artifactName} from "../scripts/e2e/permanent-probe-receipt.mjs";
const now=Date.parse("2026-12-09T18:20:00Z"),completed=Date.parse("2026-12-09T18:10:00Z");
const expected={controller:"a".repeat(40),candidate:"b".repeat(40),deployment:"dpl_probe",runId:10,attempt:1};
const env={GITHUB_REPOSITORY:scope.repository,GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/main",GITHUB_WORKFLOW_REF:scope.repository+"/"+scope.workflow+"@refs/heads/main",GITHUB_SHA:expected.controller,GITHUB_WORKFLOW_SHA:expected.controller,GITHUB_RUN_ID:"10",GITHUB_RUN_ATTEMPT:"1",PROBE_OUTCOME:"success",CLEANUP_OUTCOME:"success"};
const receipt=buildProbeReceipt(env,expected.controller,expected,completed);
const x={controller:expected.controller,candidate:expected.candidate,probeDeployment:expected.deployment,probeRunId:10,probeAttempt:1,probeReceiptSha256:receipt.sha256,deployment:"dpl_e2e"};
const ok={status:"completed",conclusion:"success"};
const steps=["Validate native protection and exact readback before SQL credentials","Verify sealed toolchain and load audited image without provider credentials","Protected read-only runtime and advisory lock Probe","Independently clean only this run and attempt","Seal Probe receipt after successful cleanup","Upload immutable Probe receipt"];
function fixture(){
 const repo={id:42,full_name:scope.repository};
 const j=steps.map((name,i)=>({name,...ok,started_at:i===4?"2026-12-09T18:09:59Z":i===5?"2026-12-09T18:10:02Z":"2026-12-09T18:09:00Z",completed_at:i===4?"2026-12-09T18:10:01Z":i===5?"2026-12-09T18:10:04Z":"2026-12-09T18:09:59Z"}));
 return {run:{id:10,run_attempt:1,event:"workflow_dispatch",head_branch:"main",head_sha:x.controller,path:scope.workflow,repository:repo,head_repository:repo,...ok},jobs:{total_count:3,jobs:["contract","audit","protected-probe"].map((name,i)=>({name,id:100+i,run_id:10,run_attempt:1,head_sha:x.controller,...ok,completed_at:"2026-12-09T18:10:05Z",steps:i===2?j:[]}))},artifacts:{total_count:1,artifacts:[{id:88,name:artifactName(10,1),expired:false,size_in_bytes:500,digest:"sha256:"+"e".repeat(64),created_at:"2026-12-09T18:10:03Z",expires_at:"2026-12-10T18:10:03Z",workflow_run:{id:10,repository_id:42,head_repository_id:42,head_branch:"main",head_sha:x.controller}}]}};
}
test("recibo canônico após sucesso e hash externo",()=>{
 assert.equal(JSON.parse(receipt.bytes).cleanup,"PASS");
 assert.ok(!Object.hasOwn(JSON.parse(receipt.bytes),"receiptSha256"));
 const m=verifyReceiptMetadata(fixture(),x,now);
 assert.equal(verifyRecoveredProbeReceipt(receipt.bytes,m,x,now).operationalAdmission,"NOT_ATTESTED");
});
for(const [name,delta] of [["probe falhou",{PROBE_OUTCOME:"failure"}],["cleanup skipped",{CLEANUP_OUTCOME:"skipped"}],["PR",{GITHUB_EVENT_NAME:"pull_request"}],["attempt",{GITHUB_RUN_ATTEMPT:"2"}]])test("não emite "+name,()=>assert.throws(()=>buildProbeReceipt({...env,...delta},expected.controller,expected,completed)));
const protectedJob=d=>d.jobs.jobs[2],artifact=d=>d.artifacts.artifacts[0];
for(const [name,mutate] of [
 ["run em andamento",d=>d.run.status="in_progress"],["run falhou",d=>d.run.conclusion="failure"],["run errado",d=>d.run.id=11],["attempt errado",d=>d.run.run_attempt=2],["workflow errado",d=>d.run.path="other"],["fork",d=>d.run.head_repository={id:43,full_name:"other/repo"}],["audit skipped",d=>d.jobs.jobs[1].conclusion="skipped"],["job attempt errado",d=>protectedJob(d).run_attempt=2],["cleanup falhou",d=>protectedJob(d).steps[3].conclusion="failure"],["upload skipped",d=>protectedJob(d).steps[5].conclusion="skipped"],["step duplicado",d=>protectedJob(d).steps.push({...protectedJob(d).steps[3]})],["artefato expirado",d=>artifact(d).expired=true],["nome de outra tentativa",d=>artifact(d).name=artifactName(10,2)],["digest ausente",d=>delete artifact(d).digest],["artefato de outro run",d=>artifact(d).workflow_run.id=11],["inventário incompleto",d=>d.artifacts.total_count=2],["recibo duplicado",d=>{d.artifacts.artifacts.push({...artifact(d),id:89});d.artifacts.total_count=2}],["ordem inválida",d=>protectedJob(d).steps[3].completed_at="2026-12-09T18:11:00Z"]
])test("rejeita "+name,()=>{const d=fixture();mutate(d);assert.throws(()=>verifyReceiptMetadata(d,x,now))});
test("digest JSON divergente e recibo antigo rejeitados",()=>{
 const m=verifyReceiptMetadata(fixture(),x,now);
 assert.throws(()=>verifyRecoveredProbeReceipt(Buffer.concat([receipt.bytes,Buffer.from(" ")]),m,x,now));
 assert.throws(()=>verifyRecoveredProbeReceipt(receipt.bytes,{...m,sealStartedAt:"2026-12-09T18:10:01Z"},x,now));
 assert.throws(()=>verifyReceiptMetadata(fixture(),x,now+3600001));
});
test("readback autenticado de duas leituras sem redirects",async()=>{
 const seen=[];
 const fetcher=async(url,o)=>{const u=new URL(url);assert.equal(u.origin,"https://api.github.com");assert.equal(o.method,"GET");assert.equal(o.redirect,"error");assert.equal(o.headers.Authorization,"Bearer synthetic-read-token");seen.push(u.pathname);const d=fixture();const value=u.pathname.endsWith("/jobs")?d.jobs:u.pathname.endsWith("/artifacts")?d.artifacts:d.run;return new Response(JSON.stringify(value),{headers:{"content-type":"application/json"}})};
 assert.equal((await readProbeReceiptMetadata("synthetic-read-token",x,{fetcher,clock:()=>now})).artifactId,88);assert.equal(seen.length,6);
});
test("metadados alterados entre leituras bloqueiam",async()=>{
 let calls=0;const fetcher=async(url)=>{const d=fixture();if(url.includes("/artifacts")&&++calls===2)d.artifacts.artifacts[0].id=99;return new Response(JSON.stringify(url.includes("/jobs")?d.jobs:url.includes("/artifacts")?d.artifacts:d.run),{headers:{"content-type":"application/json"}})};
 await assert.rejects(readProbeReceiptMetadata("synthetic-read-token",x,{fetcher,clock:()=>now}),/HOLD_PROBE_RECEIPT_METADATA/);
});

import {createHash} from "node:crypto";
import {spawnSync} from "node:child_process";
import {storageUrl,extractReceipt,recoverProbeReceipt} from "../scripts/e2e/permanent-probe-artifact.mjs";

function zip(bytes,name="receipt.json",extra=false,symlink=false){
 const script="import io,sys,zipfile,stat\nb=io.BytesIO()\nwith zipfile.ZipFile(b,'w',compression=zipfile.ZIP_DEFLATED) as z:\n i=zipfile.ZipInfo(sys.argv[1]);i.compress_type=zipfile.ZIP_DEFLATED\n if sys.argv[3]=='true': i.create_system=3;i.external_attr=(stat.S_IFLNK|0o777)<<16\n z.writestr(i,sys.stdin.buffer.read())\n if sys.argv[2]=='true': z.writestr('extra.txt','extra')\nsys.stdout.buffer.write(b.getvalue())";
 const r=spawnSync("python3",["-I","-B","-c",script,name,String(extra),String(symlink)],{input:bytes,timeout:5000,maxBuffer:131072});
 assert.equal(r.status,0);return r.stdout;
}
const archive=zip(receipt.bytes),archiveDigest="sha256:"+createHash("sha256").update(archive).digest("hex");
const location="https://syntheticstore.blob.core.windows.net/artifact/receipt.zip?sig=synthetic";
test("ZIP limitado com recibo único em memória",()=>{assert.deepEqual(extractReceipt(archive),receipt.bytes)});
for(const [name,bad] of [["traversal",()=>zip(receipt.bytes,"../receipt.json")],["arquivo extra",()=>zip(receipt.bytes,"receipt.json",true)],["symlink",()=>zip(receipt.bytes,"receipt.json",false,true)],["descompressão excessiva",()=>zip(Buffer.alloc(4097,65))],["ZIP inválido",()=>Buffer.from("not a zip")],["ZIP excessivo",()=>Buffer.alloc(65537)]])test("rejeita ZIP "+name,()=>assert.throws(()=>extractReceipt(bad()),/HOLD_PROBE_RECEIPT_ZIP/));
test("rejeita redirecionamentos fora do armazenamento permitido",()=>{
 assert.equal(storageUrl(location),location);
 for(const u of ["http://syntheticstore.blob.core.windows.net/a?sig=x","https://example.invalid/a?sig=x","https://syntheticstore.blob.core.windows.net.evil.test/a?sig=x","https://user@syntheticstore.blob.core.windows.net/a?sig=x","https://syntheticstore.blob.core.windows.net:444/a?sig=x","https://syntheticstore.blob.core.windows.net/a","https://syntheticstore.blob.core.windows.net/a?sig=x&sig=y"])assert.throws(()=>storageUrl(u));
});
function archiveMock(change={}){
 let artifactCalls=0;const seen=[];
 const fetcher=async(url,o)=>{
  const u=new URL(url);seen.push(u.origin+u.pathname);
  if(u.hostname==="syntheticstore.blob.core.windows.net"){
   assert.equal(o.headers.Authorization,undefined);assert.equal(o.credentials,"omit");assert.equal(o.redirect,"error");
   return new Response(change.bytes??archive,{status:change.storageStatus??200,headers:{"content-type":"application/zip"}});
  }
  assert.equal(u.origin,"https://api.github.com");assert.equal(o.headers.Authorization,"Bearer synthetic-token");
  if(u.pathname.endsWith("/zip")){
   assert.equal(o.redirect,"manual");assert.ok(u.pathname.endsWith("/artifacts/88/zip"));
   return new Response(null,{status:302,headers:{location:change.location??location}});
  }
  const d=fixture(),art=d.artifacts.artifacts[0];
  art.size_in_bytes=archive.length;art.digest=change.digest??archiveDigest;
  if(u.pathname.endsWith("/artifacts")&&++artifactCalls>=3&&change.changed)art.id=99;
  return new Response(JSON.stringify(u.pathname.endsWith("/jobs")?d.jobs:u.pathname.endsWith("/artifacts")?d.artifacts:d.run),{headers:{"content-type":"application/json"}});
 };
 return {seen,fetcher};
}
test("recupera ZIP e JSON com dois readbacks duplos e sem propagar token",async()=>{
 const m=archiveMock();assert.deepEqual(await recoverProbeReceipt("synthetic-token",x,{fetcher:m.fetcher,clock:()=>now}),{result:"PASS_PROBE_RECEIPT_ARTIFACT_RECOVERY_ONLY",operationalAdmission:"NOT_ATTESTED",artifactId:88});
 assert.equal(m.seen.length,14);
});
for(const [name,change] of [["digest ZIP divergente",{digest:"sha256:"+"a".repeat(64)}],["arquivo truncado",{bytes:archive.subarray(0,-1)}],["segundo redirect",{storageStatus:302}],["origem externa",{location:"https://example.invalid/zip?sig=x"}],["metadados alterados",{changed:true}]])test("bloqueia recuperação "+name,async()=>{const m=archiveMock(change);await assert.rejects(recoverProbeReceipt("synthetic-token",x,{fetcher:m.fetcher,clock:()=>now}),/HOLD_PROBE_RECEIPT_ARTIFACT/)});
