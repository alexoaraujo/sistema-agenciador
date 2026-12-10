import {test} from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {scope} from "../scripts/e2e/permanent-probe-admission.mjs";
import {executorInputs,bridgeEnvironment,parseBridgeReceipt,runPreparedPermanentProbe} from "../scripts/e2e/permanent-probe-executor.mjs";
const sha="a".repeat(40);
const env={APPROVED_MAIN_SHA:sha,CANDIDATE_SHA:"b".repeat(40),DEPLOYMENT_ID:"dpl_synthetic",GITHUB_REPOSITORY:scope.repository,GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/main",GITHUB_WORKFLOW_REF:scope.repository+"/"+scope.workflow+"@refs/heads/main",GITHUB_SHA:sha,GITHUB_WORKFLOW_SHA:sha,GITHUB_RUN_ID:"12",GITHUB_RUN_ATTEMPT:"1"};
test("executor exige inputs canônicos",()=>{
 assert.deepEqual(executorInputs(env),{controller:sha,candidate:"b".repeat(40),deployment:"dpl_synthetic",runId:12,attempt:1});
 for(const change of [{APPROVED_MAIN_SHA:"bad"},{DEPLOYMENT_ID:"../x"},{GITHUB_RUN_ID:"012"},{GITHUB_RUN_ATTEMPT:"0"},{GITHUB_RUN_ID:"9007199254740992"}])assert.throws(()=>executorInputs({...env,...change}));
});
test("ambiente do bridge não herda credenciais ou proxy",()=>{
 const e=bridgeEnvironment({...env,PEOS_GITHUB_READ_TOKEN:"secret",PEOS_PERMANENT_RUNTIME_DATABASE_URL:"secret",PGPASSWORD:"secret",HTTPS_PROXY:"secret",DOCKER_HOST:"secret"});
 assert.deepEqual(Object.keys(e).sort(),["PATH","HOME","LANG","LC_ALL","GITHUB_REPOSITORY","GITHUB_EVENT_NAME","GITHUB_REF","GITHUB_WORKFLOW_REF","GITHUB_SHA","GITHUB_WORKFLOW_SHA","GITHUB_RUN_ID","GITHUB_RUN_ATTEMPT"].sort());
 assert.ok(!JSON.stringify(e).includes("secret"));
 assert.throws(()=>bridgeEnvironment({...env,GITHUB_REF:"refs/heads/main\nsecret"}));
});
test("recibo exato e sanitizado",()=>{
 const r={result:"PERMANENT_RUNTIME_CATALOG_CHECK_ONLY",operationalAdmission:"NOT_ATTESTED"};
 assert.deepEqual(parseBridgeReceipt(JSON.stringify(r),"runtime"),r);
 for(const bad of ["not json",JSON.stringify({...r,extra:"secret"}),JSON.stringify({...r,operationalAdmission:"PASS"}),JSON.stringify({...r,result:"SKIPPED"}),"x".repeat(4097)])assert.throws(()=>parseBridgeReceipt(bad,"runtime"),/^Error: HOLD_PERMANENT_BRIDGE_RECEIPT$/);
 assert.throws(()=>parseBridgeReceipt(JSON.stringify(r),"concurrency"));
});
test("bridge rejeita contexto e entradas sem tocar Docker",()=>{
 const path=fileURLToPath(new URL("../scripts/validation/peos-permanent-preview-bridge.py",import.meta.url));
 for(const [e,input] of [[{},'{"purpose":"runtime","image":"sha256:'+"c".repeat(64)+'","url":"synthetic-secret"}'],[bridgeEnvironment(env),'{"purpose":"runtime","purpose":"concurrency"}'],[bridgeEnvironment(env),'{"purpose":"other","image":"tag","url":"synthetic-secret"}'],[bridgeEnvironment(env),"x".repeat(16385)]]){
  const r=spawnSync("python3",["-I","-B",path],{env:{PATH:process.env.PATH,...e},input,encoding:"utf8",timeout:10000});
  assert.equal(r.status,1);assert.equal(r.stdout,"");assert.equal(r.stderr.trim(),"HOLD_PERMANENT_BRIDGE");
 }
});
test("executor sem autorização não pode continuar",async()=>{await assert.rejects(runPreparedPermanentProbe({}),/HOLD_PERMANENT_PROBE_EXECUTOR/)});
