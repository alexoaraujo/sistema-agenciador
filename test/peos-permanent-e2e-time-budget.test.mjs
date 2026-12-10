import {test} from "node:test";
import assert from "node:assert/strict";
import {e2eScope as s} from "../scripts/e2e/permanent-e2e-contract.mjs";
import {createE2ETimeBudget,cleanupReserveMs,custodyGuardBudgetMs} from "../scripts/e2e/permanent-e2e-time-budget.mjs";
const start=Date.parse("2026-12-09T18:00:00Z"),x={controller:"a".repeat(40),candidate:"b".repeat(40),deployment:"dpl_e2e",probeDeployment:"dpl_probe",probeRunId:10,probeAttempt:1,probeReceiptSha256:"c".repeat(64),runId:12,attempt:1,auth0ClientIdSha256:"d".repeat(64)};
const canonical=o=>JSON.stringify(Object.fromEntries(Object.keys(o).sort().map(k=>[k,o[k]])));
function fixture(){
 const a={version:1,purpose:"permanent-preview-auth0-e2e",environment:s.environment,...Object.fromEntries(["repository","project","alias","neonProject","neonBranch","neonEndpoint","database"].map(k=>[k,s[k]])),...x,issuedAt:"2026-12-09T18:00:00Z",expiresAt:"2026-12-09T19:00:00Z",revoked:false};
 const e={PEOS_PERMANENT_E2E_AUTHORIZATION:canonical(a)};
 let wall=start,mono=0;
 const budget=createE2ETimeBudget(e,x,{clock:()=>wall,monotonic:()=>mono});
 return {e,a,budget,advance:(w,m=w)=>{wall+=w;mono+=m}};
}
test("guard uses elapsed time and preserves cleanup reserve",async()=>{
 const f=fixture();
 assert.equal(await f.budget.runGuard(async()=>{f.advance(30000);return "verified"}),"verified");
 assert.equal(f.budget.remaining(),3570000);
 f.advance(3570000-cleanupReserveMs-custodyGuardBudgetMs);
 let invoked=0;
 await assert.rejects(f.budget.runGuard(async()=>{invoked++}),/HOLD_E2E_TIME_BUDGET_INSUFFICIENT/);
 assert.equal(invoked,0);
 f.budget.requireRemaining(90000);
});
test("guard overrun latches HOLD without retry",async()=>{
 const f=fixture();
 await assert.rejects(f.budget.runGuard(async()=>f.advance(custodyGuardBudgetMs+1)),/HOLD_E2E_TIME_BUDGET_GUARD/);
 assert.throws(()=>f.budget.remaining(),/HOLD_E2E_TIME_BUDGET_CLOCK_OR_AUTHORIZATION/);
});
test("wall clock rollback, skew or monotonic rollback cannot extend authorization",()=>{
 for(const times of [[-1,1],[10000,1],[1,-1]]){
  const f=fixture();f.advance(...times);
  assert.throws(()=>f.budget.remaining(),/HOLD_E2E_TIME_BUDGET_CLOCK_OR_AUTHORIZATION/);
 }
});
test("changed authorization and exact reserve boundary fail closed",()=>{
 const f=fixture();f.e.PEOS_PERMANENT_E2E_AUTHORIZATION=canonical({...f.a,revoked:true});
 assert.throws(()=>f.budget.remaining(),/HOLD_E2E_TIME_BUDGET_CLOCK_OR_AUTHORIZATION/);
 const g=fixture();g.advance(3600000-cleanupReserveMs);
 assert.throws(()=>g.budget.requireRemaining(0),/HOLD_E2E_TIME_BUDGET_CLOCK_OR_AUTHORIZATION/);
});
