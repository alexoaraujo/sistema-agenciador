import {test} from "node:test";
import assert from "node:assert/strict";
import {e2eScope as s} from "../scripts/e2e/permanent-e2e-contract.mjs";
import {mkdtemp,mkdir,chmod,rm,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {checkAuditSubprocessContract,createPreparedAuditReader} from "../scripts/e2e/permanent-e2e-audit-subprocess.mjs";
const x={controller:"a".repeat(40),runId:12,attempt:1};
const e={GITHUB_REPOSITORY:s.repository,GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/main",GITHUB_WORKFLOW_REF:s.repository+"/"+s.workflow+"@refs/heads/main",GITHUB_SHA:x.controller,GITHUB_WORKFLOW_SHA:x.controller,GITHUB_RUN_ID:"12",GITHUB_RUN_ATTEMPT:"1",RUNNER_TEMP:"/tmp",PEOS_PERMANENT_AUDIT_DATABASE_URL:"must-not-be-forwarded"};
test("subprocesso Python real executa somente contrato sintético",()=>{
 assert.deepEqual(checkAuditSubprocessContract(e,x.controller,x),{result:"PASS_AUDIT_SUBPROCESS_CONTRACT_ONLY",operationalAdmission:"NOT_ATTESTED",liveExecutionAuthorized:false});
});
test("subprocesso rejeita escopo divergente",()=>{
 for(const patch of [{GITHUB_REF:"refs/heads/preview"},{GITHUB_EVENT_NAME:"pull_request"},{GITHUB_WORKFLOW_SHA:"b".repeat(40)},{GITHUB_RUN_ATTEMPT:"2"},{RUNNER_TEMP:"relative"}])
 assert.throws(()=>checkAuditSubprocessContract({...e,...patch},x.controller,x),/HOLD_AUDIT_SUBPROCESS_CONTRACT/);
});

test("executor auditado bloqueia escopo ou diretório inválido antes de Docker",async t=>{
 const d=await mkdtemp(join(tmpdir(),"peos-audit-prepared-"));t.after(()=>rm(d,{recursive:true,force:true}));
 let guards=0;const options={guard:async()=>{guards++}};
 await assert.rejects(createPreparedAuditReader({...e,GITHUB_REF:"refs/heads/preview"},x.controller,x,options),/HOLD_PREPARED_AUDIT_READER/);
 assert.equal(guards,0);
 const root=join(d,"peos-permanent-e2e-private-12-1");
 await mkdir(root,{mode:0o700});await chmod(root,0o755);
 await assert.rejects(createPreparedAuditReader({...e,RUNNER_TEMP:d},x.controller,x,options),/HOLD_PREPARED_AUDIT_READER/);
 assert.equal(guards,1);
 await chmod(root,0o700);
 const toolchain=join(d,"peos-permanent-e2e-toolchain");await mkdir(toolchain,{mode:0o700});
 await writeFile(join(toolchain,"manifest.json"),"{}");
 await assert.rejects(createPreparedAuditReader({...e,RUNNER_TEMP:d,AGENCY_TOOLCHAIN_MANIFEST_SHA:"0".repeat(64)},x.controller,x,options),/HOLD_PREPARED_AUDIT_READER/);
 assert.equal(guards,2);
});
