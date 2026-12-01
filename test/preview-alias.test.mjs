import test from "node:test";
import assert from "node:assert/strict";
import { awaitExactPreviewAlias } from "../scripts/e2e/await-exact-preview-alias.mjs";

const sha = "a".repeat(40), hostname = "preview.example.test";
const config = {projectId:"prj_test", teamId:"team_test", branch:"feature", sha, hostname, headers:{}, attempts:3};
const ready = {uid:"dpl_test", projectId:config.projectId, meta:{githubCommitSha:sha, githubCommitRef:config.branch}, target:null, url:"deployment.example.test", readyState:"READY"};
const response = body => ({ok:true, json:async()=>body});
function fixture(deployments, aliasLists) {
  let lists=0, aliases=0, waits=0;
  return {args:{...config, sleep:async()=>{waits++;}, fetchImpl:async url=>{
    if (url.includes("/v6/deployments?")) {
      const q=new URL(url).searchParams;
      assert.equal(q.get("sha"),sha); assert.equal(q.get("branch"),config.branch);
      return response({deployments:deployments[Math.min(lists++,deployments.length-1)]});
    }
    assert.match(url,/\/dpl_test\/aliases\?/);
    return response({aliases:aliasLists[Math.min(aliases++,aliasLists.length-1)]});
  }}, counts:()=>({lists,aliases,waits})};
}
test("READY before alias assignment retries and succeeds only on exact alias",async()=>{
  const f=fixture([[ready]],[[],[{alias:hostname}]]);
  assert.equal(await awaitExactPreviewAlias(f.args),"dpl_test");
  assert.deepEqual(f.counts(),{lists:2,aliases:2,waits:1});
});
test("never assigned alias fails closed at retry limit",async()=>{
  const f=fixture([[ready]],[["other.example.test"]]);
  await assert.rejects(awaitExactPreviewAlias(f.args),/VERCEL_BRANCH_ALIAS_NOT_BOUND_TO_EXACT_SHA/);
  assert.deepEqual(f.counts(),{lists:3,aliases:3,waits:2});
});
test("wrong SHA, branch, project and production are never accepted",async()=>{
  const f=fixture([[{...ready,meta:{...ready.meta,githubCommitSha:"b".repeat(40)}},{...ready,meta:{...ready.meta,githubCommitRef:"other"}},{...ready,projectId:"prj_other"},{...ready,target:"production"}]],[[hostname]]);
  await assert.rejects(awaitExactPreviewAlias(f.args),/VERCEL_EXACT_SHA_PREVIEW_NOT_READY/);
  assert.equal(f.counts().aliases,0);
});
test("building deployment can become READY and bound",async()=>{
  const f=fixture([[{...ready,readyState:"BUILDING"}],[ready]],[[hostname]]);
  assert.equal(await awaitExactPreviewAlias(f.args),"dpl_test");
  assert.equal(f.counts().waits,1);
});
test("terminal deployment failure is not retried",async()=>{
  const f=fixture([[{...ready,readyState:"ERROR"}]],[[hostname]]);
  await assert.rejects(awaitExactPreviewAlias(f.args),/VERCEL_PREVIEW_DEPLOYMENT_FAILED/);
  assert.deepEqual(f.counts(),{lists:1,aliases:0,waits:0});
});
