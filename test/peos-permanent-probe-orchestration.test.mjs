import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {mkdtemp,writeFile,rm,symlink,readFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {scope} from "../scripts/e2e/permanent-probe-admission.mjs";
import {verifySealedToolchain,orchestratePermanentProbe} from "../scripts/e2e/permanent-probe-orchestration.mjs";
import {permanentNeonProfile} from "../scripts/e2e/permanent-neon-contract.mjs";

const p=permanentNeonProfile("preview"),now=Date.parse("2026-12-09T18:20:00Z"),KEY="PEOS_PERMANENT_PROBE_AUTHORIZATION";
const x={controller:"a".repeat(40),candidate:"b".repeat(40),deployment:"dpl_synthetic",runId:12,attempt:1};
const image="sha256:"+"c".repeat(64);
const a={version:1,purpose:"permanent-preview-probe-read-only",repository:scope.repository,environment:scope.environment,project:scope.project,alias:scope.alias,neonProject:scope.neonProject,neonBranch:scope.neonBranch,neonEndpoint:scope.neonEndpoint,database:scope.database,...x,issuedAt:"2026-12-09T18:00:00Z",expiresAt:"2026-12-09T19:00:00Z",revoked:false};
const raw=JSON.stringify(Object.fromEntries(Object.keys(a).sort().map(k=>[k,a[k]])));
const context={GITHUB_REPOSITORY:scope.repository,GITHUB_SHA:x.controller,GITHUB_RUN_ID:"12",GITHUB_RUN_ATTEMPT:"1"};
const url=()=>"postgresql://agenciador_runtime_login:synthetic@"+p.host+"/agenciador?sslmode=verify-full&channel_binding=require";
const sha=v=>createHash("sha256").update(v).digest("hex");
const goodReadback=()=>({result:"PASS_PERMANENT_PROBE_TRANSPORT_READBACK_ONLY",operationalAdmission:"NOT_ATTESTED",liveExecutionAuthorized:false});
const goodSql=result=>({result,operationalAdmission:"NOT_ATTESTED"});
async function fixture(t){
 const dir=await mkdtemp(join(tmpdir(),"peos-seal-"));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const files={};
 for(const name of ["pg19.tar","age","age-keygen"]){const bytes="synthetic-"+name;await writeFile(join(dir,name),bytes);files[name]=sha(bytes)}
 const manifest={context:{...context},image_id:image,files};
 const env={...context,GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/main",GITHUB_WORKFLOW_REF:scope.repository+"/"+scope.workflow+"@refs/heads/main",GITHUB_WORKFLOW_SHA:x.controller,[KEY]:raw,PEOS_PERMANENT_RUNTIME_DATABASE_URL:url()};
 async function seal(){const bytes=JSON.stringify(manifest)+"\n";await writeFile(join(dir,"manifest.json"),bytes);env.AGENCY_TOOLCHAIN_MANIFEST_SHA=sha(bytes)}
 await seal();
 const calls=[];
 const adapters={
  readback:async()=>{calls.push("readback");return goodReadback()},
  inspectImage:async i=>{assert.equal(i,image);calls.push("inspect");return image+" linux/amd64"},
  runtimeCatalog:async(i,u)=>{assert.equal(i,image);assert.equal(u,url());calls.push("runtime");return goodSql("PERMANENT_RUNTIME_CATALOG_CHECK_ONLY")},
  concurrencyCheck:async(i,u)=>{assert.equal(i,image);assert.equal(u,url());calls.push("concurrency");return goodSql("PERMANENT_ADVISORY_LOCK_CHECK_ONLY")}
 };
 return {dir,env,manifest,seal,calls,adapters,run:(clock=()=>now)=>orchestratePermanentProbe(env,x.controller,x,dir,adapters,{clock})};
}
const reject=p=>assert.rejects(p,err=>err.message==="HOLD_PERMANENT_PROBE_ORCHESTRATION");
test("manifesto selado e contexto exato",async t=>{const f=await fixture(t);assert.deepEqual(await verifySealedToolchain(f.dir,f.env,x),{image,manifestSha:f.env.AGENCY_TOOLCHAIN_MANIFEST_SHA})});
test("ordem readback, inspeção, runtime, readback, concorrência e postcheck",async t=>{
 const f=await fixture(t);
 assert.deepEqual(await f.run(),{result:"PASS_PERMANENT_PROBE_ORCHESTRATION_CONTRACT_ONLY",operationalAdmission:"NOT_ATTESTED",liveExecutionAuthorized:false});
 assert.deepEqual(f.calls,["readback","inspect","runtime","readback","inspect","readback","inspect","concurrency","readback","inspect"]);
});
for(const [name,mutate] of [
 ["digest ausente",async f=>delete f.env.AGENCY_TOOLCHAIN_MANIFEST_SHA],
 ["manifesto adulterado",async f=>writeFile(join(f.dir,"manifest.json"),"{}")],
 ["artefato adulterado",async f=>writeFile(join(f.dir,"pg19.tar"),"other")],
 ["arquivo extra",async f=>writeFile(join(f.dir,"extra"),"x")],
 ["arquivo ausente",async f=>rm(join(f.dir,"age"))],
 ["link simbólico",async f=>{await rm(join(f.dir,"age"));await symlink(join(f.dir,"age-keygen"),join(f.dir,"age"))}],
 ["run divergente",async f=>{f.manifest.context.GITHUB_RUN_ID="13";await f.seal()}],
 ["attempt divergente",async f=>{f.manifest.context.GITHUB_RUN_ATTEMPT="2";await f.seal()}],
 ["SHA divergente",async f=>{f.manifest.context.GITHUB_SHA="d".repeat(40);await f.seal()}],
 ["imagem por tag",async f=>{f.manifest.image_id="postgres:latest";await f.seal()}],
 ["manifesto campo extra",async f=>{f.manifest.untrusted=true;await f.seal()}],
 ["credencial de outro banco",async f=>{f.env.PEOS_PERMANENT_RUNTIME_DATABASE_URL=url("runtime").replace("/agenciador?","/agenciador_db?")}],
 ["executor fora da main",async f=>{f.env.GITHUB_REF="refs/heads/preview"}],
 ["autorização ausente",async f=>delete f.env[KEY]]
])test("rejeita "+name+" antes de adaptadores",async t=>{const f=await fixture(t);await mutate(f);await reject(f.run());assert.deepEqual(f.calls,[])});
test("concurrency reutiliza o mesmo runtime login e rejeita credencial distinta",async t=>{const f=await fixture(t);f.env.PEOS_PERMANENT_CONCURRENCY_DATABASE_URL="postgresql://agenciador_concurrency_login:synthetic@"+p.host+"/agenciador?sslmode=verify-full&channel_binding=require";await reject(f.run());assert.deepEqual(f.calls,[])});
test("readback inválido impede SQL",async t=>{const f=await fixture(t);f.adapters.readback=async()=>({result:"SKIPPED"});await reject(f.run());assert.deepEqual(f.calls,[])});
test("imagem divergente impede SQL",async t=>{const f=await fixture(t);f.adapters.inspectImage=async()=>image+" linux/arm64";await reject(f.run());assert.deepEqual(f.calls,["readback"])});
test("runtime inválido impede concorrência",async t=>{const f=await fixture(t);f.adapters.runtimeCatalog=async()=>({result:"SKIPPED"});await reject(f.run());assert.deepEqual(f.calls,["readback","inspect","readback","inspect"])});
test("revogação após runtime impede concorrência",async t=>{const f=await fixture(t);f.adapters.runtimeCatalog=async()=>{f.env[KEY]=raw.replace('"revoked":false','"revoked":true');return goodSql("PERMANENT_RUNTIME_CATALOG_CHECK_ONLY")};await reject(f.run());assert.deepEqual(f.calls,["readback","inspect"])});
test("expiração após runtime impede concorrência",async t=>{const f=await fixture(t);let time=now;f.adapters.runtimeCatalog=async()=>{time=Date.parse("2026-12-09T19:00:00Z");return goodSql("PERMANENT_RUNTIME_CATALOG_CHECK_ONLY")};await reject(f.run(()=>time));assert.deepEqual(f.calls,["readback","inspect"])});
test("postcheck final falho rejeita todo resultado",async t=>{const f=await fixture(t);let count=0;f.adapters.readback=async()=>++count===4?{result:"SKIPPED"}:goodReadback();await reject(f.run());assert.equal(count,4)});
test("falha de concorrência sanitizada",async t=>{const f=await fixture(t);f.adapters.concurrencyCheck=async()=>{throw Error("synthetic-secret")};await reject(f.run())});

test("falha no runtime exige postcheck e impede concorrência",async t=>{const f=await fixture(t);f.adapters.runtimeCatalog=async()=>{throw Error("synthetic-secret")};await reject(f.run());assert.deepEqual(f.calls,["readback","inspect","readback","inspect"])});
test("falha na concorrência exige postcheck",async t=>{const f=await fixture(t);let count=0;f.adapters.readback=async()=>{count++;return goodReadback()};f.adapters.concurrencyCheck=async()=>{throw Error("synthetic-secret")};await reject(f.run());assert.equal(count,4)});
