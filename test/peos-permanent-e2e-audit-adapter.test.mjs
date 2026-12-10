import {test} from "node:test";
import assert from "node:assert/strict";
import {e2eScope as s,resources} from "../scripts/e2e/permanent-e2e-contract.mjs";
import {createAuditReader,verifyAuditConnection,parseAuditBridgeReceipt} from "../scripts/e2e/permanent-e2e-audit-adapter.mjs";
import {verifyFixtureAudit} from "../scripts/e2e/permanent-e2e-crud.mjs";
const now=Date.parse("2026-12-09T18:20:00Z"),owner="auth0|synthetic";
const x={controller:"a".repeat(40),candidate:"b".repeat(40),deployment:"dpl_e2e",probeDeployment:"dpl_probe",probeRunId:10,probeAttempt:1,probeReceiptSha256:"c".repeat(64),runId:12,attempt:1,auth0ClientIdSha256:"d".repeat(64)};
const shared=Object.fromEntries(["repository","project","alias","neonProject","neonBranch","neonEndpoint","database"].map(k=>[k,s[k]]));
const a={version:1,purpose:"permanent-preview-auth0-e2e",environment:s.environment,...shared,...x,issuedAt:"2026-12-09T18:00:00Z",expiresAt:"2026-12-09T19:00:00Z",revoked:false};
const canonical=o=>JSON.stringify(Object.fromEntries(Object.keys(o).sort().map(k=>[k,o[k]])));
const key="PEOS_PERMANENT_E2E_AUTHORIZATION",image="sha256:"+"e".repeat(64);
const url="postgresql://agenciador_audit_login:synthetic@"+s.neonEndpoint+".c-2.sa-east-1.aws.neon.tech/"+s.database+"?sslmode=verify-full&channel_binding=require";
const env=()=>({GITHUB_REPOSITORY:s.repository,GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/main",GITHUB_WORKFLOW_REF:s.repository+"/"+s.workflow+"@refs/heads/main",GITHUB_SHA:x.controller,GITHUB_WORKFLOW_SHA:x.controller,GITHUB_RUN_ID:"12",GITHUB_RUN_ATTEMPT:"1",RUNNER_TEMP:"/tmp",AGENCY_PG_IMAGE_ID:image,PEOS_PERMANENT_AUDIT_DATABASE_URL:url,[key]:canonical(a),AUTH0_CLIENT_SECRET:"synthetic-secret",PEOS_GITHUB_READ_TOKEN:"synthetic-token"});
const ids=Object.fromEntries(resources.map((r,i)=>[r,"00000000-0000-4000-8000-"+String(i+1).padStart(12,"0")]));
function receipt(){
 let i=0;
 const singular={companies:"company",drivers:"driver",vehicles:"vehicle",loads:"load",freights:"freight"};
 const rows=resources.flatMap(r=>["created","updated",...(["drivers","vehicles"].includes(r)?["documents_checked"]:[]),r==="freights"?"cancelled":"archived"].map(v=>({id:String(++i),entity_id:ids[r],event_type:singular[r]+"."+v,actor_subject:owner,occurred_at:"2026-12-09T18:20:00.000000Z"})));
 return {result:"PASS_AUDIT_TRANSPORT_COMPONENT_ONLY",operationalAdmission:"NOT_ATTESTED",rows};
}
test("auditRead integra contrato CRUD sem credenciais em ambiente filho",async()=>{
 const e=env(),calls=[];
 const read=createAuditReader(e,x.controller,x,image,{clock:()=>now,guard:async()=>calls.push("guard"),transport:async({input,env:child})=>{
  calls.push("transport");assert.deepEqual(JSON.parse(input),{purpose:"fixture-audit",image,url,ids});
  assert.equal(child.PEOS_E2E_PRIVATE_DIR,"/tmp/peos-permanent-e2e-private-12-1");
  for(const k of ["PEOS_PERMANENT_AUDIT_DATABASE_URL",key,"AUTH0_CLIENT_SECRET","PEOS_GITHUB_READ_TOKEN"])assert.ok(!Object.hasOwn(child,k));
  return JSON.stringify(receipt());
 }});
 const rows=await read(ids);assert.deepEqual(calls,["guard","transport","guard"]);
 assert.equal(verifyFixtureAudit(rows,ids,owner,now,now).operationalAdmission,"NOT_ATTESTED");
 assert.ok(Object.isFrozen(rows)&&Object.isFrozen(rows[0]));
});
test("conexão recusa role, host, porta e parâmetros divergentes",()=>{
 assert.equal(verifyAuditConnection(url).result,"PASS_AUDIT_CONNECTION_FORMAT_ONLY");
 for(const v of [url.replace("audit_login","runtime_login"),url.replace(s.neonEndpoint,"ep-other"),url.replace(".tech/",".tech:5432/"),url.replace("verify-full","require"),url+"&channel_binding=require",url.replace("synthetic","%0A")])assert.throws(()=>verifyAuditConnection(v),/HOLD_AUDIT_CONNECTION_FORMAT/);
});
test("fail closed antes de transporte e após revogação",async()=>{
 for(const patch of [{GITHUB_REF:"refs/heads/development"},{AGENCY_PG_IMAGE_ID:"sha256:"+"f".repeat(64)},{[key]:canonical({...a,revoked:true})}]){
  let called=false;const read=createAuditReader({...env(),...patch},x.controller,x,image,{clock:()=>now,guard:async()=>{},transport:async()=>{called=true}});
  await assert.rejects(read(ids),/HOLD_PERMANENT_E2E_AUDIT_ADAPTER/);assert.equal(called,false);
 }
 const e=env();let count=0;
 const read=createAuditReader(e,x.controller,x,image,{clock:()=>now,guard:async()=>{count++},transport:async()=>{e[key]=canonical({...a,revoked:true});return JSON.stringify(receipt())}});
 await assert.rejects(read(ids),/HOLD_PERMANENT_E2E_AUDIT_ADAPTER/);assert.equal(count,2);
});
test("recibo limitado e vinculado aos cinco IDs",()=>{
 for(const mutate of [r=>r.rows.pop(),r=>r.rows[0].entity_id="00000000-0000-4000-8000-000000000099",r=>r.rows[1].id=r.rows[0].id,r=>r.rows[0].id="9223372036854775808",r=>r.rows[0].secret="synthetic",r=>r.operationalAdmission="PASS",r=>r.rows[0].occurred_at="invalid"]){
  const r=receipt();mutate(r);assert.throws(()=>parseAuditBridgeReceipt(JSON.stringify(r),ids),/HOLD_AUDIT_BRIDGE_RECEIPT/);
 }
 assert.throws(()=>parseAuditBridgeReceipt("x".repeat(65537),ids),/HOLD_AUDIT_BRIDGE_RECEIPT/);
});
