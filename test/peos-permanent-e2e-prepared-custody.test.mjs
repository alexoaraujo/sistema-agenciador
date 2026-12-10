import {test} from "node:test";
import assert from "node:assert/strict";
import {openPreparedCustody,exercisePreparedBrowserCore} from "../scripts/e2e/permanent-e2e-prepared-custody.mjs";
test("prepared custody imports concrete adapters and rejects non-dispatch context",async()=>{
 await assert.rejects(openPreparedCustody({GITHUB_EVENT_NAME:"pull_request"}),/HOLD_PREPARED_CUSTODY/);
});
test("prepared browser composition rejects invalid dispatch before touching browser",async()=>{
 let calls=0;
 const browser={newContext:async()=>{calls++;throw Error("unexpected browser")}};
 await assert.rejects(exercisePreparedBrowserCore(browser,{GITHUB_EVENT_NAME:"pull_request"}),/HOLD_PREPARED_BROWSER_CORE/);
 assert.equal(calls,0);
});
