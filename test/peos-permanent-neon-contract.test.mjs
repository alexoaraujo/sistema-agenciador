import test from "node:test";
import assert from "node:assert/strict";
import {permanentNeonProfile,verifyPermanentNeonReadback,verifyPermanentConnection} from "../scripts/e2e/permanent-neon-contract.mjs";
function fixture(name="preview"){
 const p=permanentNeonProfile(name);
 return {p,branch:{id:p.branch,project_id:p.project,parent_id:p.parent,name,default:false,current_state:"ready",expires_at:null},
 endpoint:{id:p.endpoint,project_id:p.project,branch_id:p.branch,host:p.host,type:"read_write",disabled:false}};
}
function url(p,user="agenciador_runtime_login"){return "postgresql://"+user+":synthetic@"+p.host+"/agenciador?sslmode=verify-full&channel_binding=require"}
for(const name of ["preview","development"]){
 test("exact permanent metadata "+name,()=>{const {branch,endpoint}=fixture(name);assert.equal(verifyPermanentNeonReadback(name,branch,endpoint).operationalAdmission,"NOT_ATTESTED")});
 test("exact connection formats "+name,()=>{const {p}=fixture(name);for(const purpose of ["runtime","concurrency"]){const result=verifyPermanentConnection(name,purpose,url(p));assert.equal(result.operationalAdmission,"NOT_ATTESTED");assert.ok(!JSON.stringify(result).includes("synthetic"))}});
}
for(const [label,mutate] of [
 ["wrong project",d=>d.branch.project_id="production"],
 ["wrong parent",d=>d.branch.parent_id="br-other"],
 ["wrong branch",d=>d.branch.id="br-other"],
 ["wrong name",d=>d.branch.name="development"],
 ["default branch",d=>d.branch.default=true],
 ["not ready",d=>d.branch.current_state="init"],
 ["temporary lease",d=>d.branch.expires_at="2026-12-10T00:00:00Z"],
 ["wrong endpoint",d=>d.endpoint.id="ep-other"],
 ["wrong endpoint branch",d=>d.endpoint.branch_id="br-other"],
 ["wrong endpoint project",d=>d.endpoint.project_id="production"],
 ["wrong host",d=>d.endpoint.host="example.org"],
 ["read only",d=>d.endpoint.type="read_only"],
 ["disabled",d=>d.endpoint.disabled=true]
])test("reject "+label,()=>{const d=fixture();mutate(d);assert.throws(()=>verifyPermanentNeonReadback("preview",d.branch,d.endpoint))});
for(const [label,mutate] of [
 ["legacy database",u=>u.replace("/agenciador?","/agenciador_db?")],
 ["wrong role",u=>u.replace("runtime_login","migrator_login")],
 ["wrong endpoint",u=>u.replace(fixture().p.host,fixture("development").p.host)],
 ["pooler",u=>u.replace(".c-2","-pooler.c-2")],
 ["weak TLS",u=>u.replace("verify-full","require")],
 ["weak channel binding",u=>u.replace("channel_binding=require","channel_binding=prefer")],
 ["duplicate query",u=>u+"&sslmode=verify-full"],
 ["extra option",u=>u+"&application_name=x"],
 ["missing password",u=>u.replace(":synthetic","")],
 ["encoded newline",u=>u.replace("synthetic","%0A")],
 ["porta padrão explícita",u=>u.replace("/agenciador",":5432/agenciador")],
 ["bad port",u=>u.replace("/agenciador",":5433/agenciador")],
 ["empty fragment",u=>u+"#"],
 ["normalized authority",u=>u.replace(fixture().p.host,fixture().p.host.toUpperCase())],
 ["fragment",u=>u+"#bad"]
])test("reject connection "+label,()=>assert.throws(()=>verifyPermanentConnection("preview","runtime",mutate(url(fixture().p)))));
test("reject unlisted profile and purpose",()=>{assert.throws(()=>permanentNeonProfile("production"));assert.throws(()=>permanentNeonProfile("__proto__"));assert.throws(()=>verifyPermanentConnection("preview","owner",url(fixture().p)))});

test("concurrency cannot authenticate as the historical NOLOGIN role",()=>{
 for(const name of ["preview","development"]){const {p}=fixture(name);
  assert.throws(()=>verifyPermanentConnection(name,"concurrency",url(p,"agenciador_concurrency_login")));
  assert.throws(()=>verifyPermanentConnection(name,"concurrency",url(p,"agenciador_migrator_login")));
 }
});
