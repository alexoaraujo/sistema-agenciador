import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,rm,symlink} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {resolvePreparedChromium,launchPreparedChromium,runPreparedBrowserComponent} from "../scripts/e2e/permanent-e2e-chromium-launcher.mjs";
test("launcher rejects invalid protected dispatch before browser launch",async()=>{
 await assert.rejects(runPreparedBrowserComponent({GITHUB_EVENT_NAME:"pull_request"}),/HOLD_PREPARED_BROWSER_COMPONENT/);
});
test("launcher rejects missing or redirected runtime directories",async t=>{
 const root=await mkdtemp(join(tmpdir(),"peos-launcher-"));t.after(()=>rm(root,{recursive:true,force:true}));
 await assert.rejects(resolvePreparedChromium({RUNNER_TEMP:root}),/HOLD_PREPARED_CHROMIUM_RESOLUTION/);
 const home=join(root,"peos-permanent-e2e-playwright");await mkdir(home,{mode:0o700});
 await symlink(root,join(home,"browsers"));
 await assert.rejects(launchPreparedChromium({RUNNER_TEMP:root}),/HOLD_PREPARED_CHROMIUM_LAUNCH/);
});
