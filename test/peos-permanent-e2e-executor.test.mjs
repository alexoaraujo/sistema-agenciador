import {test} from "node:test";
import assert from "node:assert/strict";
import {e2eExecutorInputs} from "../scripts/e2e/permanent-e2e-executor.mjs";
import {e2eScope as s,verifyE2EExecutor} from "../scripts/e2e/permanent-e2e-contract.mjs";
const e={APPROVED_MAIN_SHA:"a".repeat(40),CANDIDATE_SHA:"b".repeat(40),DEPLOYMENT_ID:"dpl_e2e",PROBE_DEPLOYMENT_ID:"dpl_probe",PROBE_RUN_ID:"10",PROBE_RUN_ATTEMPT:"1",PROBE_RECEIPT_SHA256:"c".repeat(64),AUTH0_CLIENT_ID_SHA256:"d".repeat(64),GITHUB_RUN_ID:"12",GITHUB_RUN_ATTEMPT:"1"};
test("dispatch E2E vincula todos os inputs e run/attempt",()=>{
 const x=e2eExecutorInputs(e);
 assert.deepEqual(x,{controller:e.APPROVED_MAIN_SHA,candidate:e.CANDIDATE_SHA,deployment:e.DEPLOYMENT_ID,probeDeployment:e.PROBE_DEPLOYMENT_ID,probeRunId:10,probeAttempt:1,probeReceiptSha256:e.PROBE_RECEIPT_SHA256,runId:12,attempt:1,auth0ClientIdSha256:e.AUTH0_CLIENT_ID_SHA256});
 assert.ok(Object.isFrozen(x));
 const c={...e,GITHUB_REPOSITORY:s.repository,GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/main",GITHUB_WORKFLOW_REF:s.repository+"/"+s.workflow+"@refs/heads/main",GITHUB_SHA:x.controller,GITHUB_WORKFLOW_SHA:x.controller};
 assert.doesNotThrow(()=>verifyE2EExecutor(c,x.controller,x));
 for(const patch of [{GITHUB_REF:"refs/heads/preview"},{GITHUB_EVENT_NAME:"pull_request"},{GITHUB_WORKFLOW_SHA:"e".repeat(40)},{GITHUB_RUN_ATTEMPT:"2"}])assert.throws(()=>verifyE2EExecutor({...c,...patch},x.controller,x));
});
test("inputs ambíguos, incompletos ou inseguros mantêm HOLD",()=>{
 for(const patch of [{APPROVED_MAIN_SHA:"main"},{CANDIDATE_SHA:"A".repeat(40)},{DEPLOYMENT_ID:e.PROBE_DEPLOYMENT_ID},{PROBE_DEPLOYMENT_ID:"dpl_../bad"},{PROBE_RUN_ID:e.GITHUB_RUN_ID},{PROBE_RUN_ID:"01"},{PROBE_RUN_ATTEMPT:"0"},{GITHUB_RUN_ATTEMPT:"1.0"},{GITHUB_RUN_ID:"9007199254740992"},{PROBE_RECEIPT_SHA256:""},{AUTH0_CLIENT_ID_SHA256:"invalid"}])assert.throws(()=>e2eExecutorInputs({...e,...patch}),/HOLD_E2E_EXECUTOR_INPUTS/);
});
