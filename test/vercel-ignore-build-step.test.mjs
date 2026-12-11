import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import test from "node:test";
import {readFileSync} from "node:fs";
const script=fileURLToPath(new URL("../scripts/vercel/ignore-build-step.sh",import.meta.url));
const sha="a".repeat(40);
const p2="prj_I7D83LpNZQRk3i2ljbeiCFNqTCkx";
const principal="prj_3vdcS8oG8Hp0UGdbFt6fgWbbeiEP";
const defaults={VERCEL_ENV:"preview",VERCEL_TARGET_ENV:"preview",VERCEL_GIT_PROVIDER:"github",VERCEL_GIT_REPO_ID:"1475209225",VERCEL_PROJECT_ID:p2,VERCEL_GIT_REPO_OWNER:"alexoaraujo",VERCEL_GIT_REPO_SLUG:"sistema-agenciador",VERCEL_GIT_COMMIT_REF:"preview",VERCEL_GIT_COMMIT_SHA:sha,PEOS_PREVIEW_BUILD_APPROVED_SHA:sha};
function run(overrides={}) {
 const result=spawnSync("bash",[script],{env:{PATH:process.env.PATH??"/usr/bin:/bin",...defaults,...overrides},encoding:"utf8"});
 assert.ifError(result.error);
 assert.equal(result.signal,null);
 return result.status;
}
test("approved permanent P2 Preview may build",()=>assert.equal(run(),1));
test("principal project preserves its existing Preview build policy",()=>{
 assert.equal(run({VERCEL_PROJECT_ID:principal,VERCEL_GIT_COMMIT_REF:"feature/example",PEOS_PREVIEW_BUILD_APPROVED_SHA:""}),1);
});
test("legacy P2 postmerge requires its own exact approved SHA",()=>{
 const legacy={VERCEL_GIT_COMMIT_REF:"peos-postmerge-preview-main-20261208"};
 assert.equal(run(legacy),0);
 assert.equal(run({...legacy,AGENCY_OPERATIONAL_APPROVED_SHA:sha}),1);
});
const blocked=[
 ["development",{VERCEL_GIT_COMMIT_REF:"development"}],
 ["feature",{VERCEL_GIT_COMMIT_REF:"feature/x"}],
 ["production",{VERCEL_ENV:"production",VERCEL_GIT_COMMIT_REF:"main"}],
 ["missing env",{VERCEL_ENV:""}],
 ["missing target environment",{VERCEL_TARGET_ENV:""}],
 ["wrong target environment",{VERCEL_TARGET_ENV:"production"}],
 ["missing Git provider",{VERCEL_GIT_PROVIDER:""}],
 ["wrong Git provider",{VERCEL_GIT_PROVIDER:"gitlab"}],
 ["missing repository ID",{VERCEL_GIT_REPO_ID:""}],
 ["wrong repository ID",{VERCEL_GIT_REPO_ID:"0000000000"}],
 ["unknown project",{VERCEL_PROJECT_ID:"prj_unknown"}],
 ["missing project",{VERCEL_PROJECT_ID:""}],
 ["fork",{VERCEL_GIT_REPO_OWNER:"other"}],
 ["wrong repo",{VERCEL_GIT_REPO_SLUG:"other"}],
 ["missing repo",{VERCEL_GIT_REPO_SLUG:""}],
 ["wrong SHA",{VERCEL_GIT_COMMIT_SHA:"b".repeat(40)}],
 ["missing SHA",{VERCEL_GIT_COMMIT_SHA:""}],
 ["missing approval",{PEOS_PREVIEW_BUILD_APPROVED_SHA:""}],
 ["malformed SHA",{PEOS_PREVIEW_BUILD_APPROVED_SHA:"xyz",VERCEL_GIT_COMMIT_SHA:"xyz"}]
];
for(const [name,env] of blocked)test("skip "+name,()=>assert.equal(run(env),0));
test("static Git configuration blocks candidate, development and main while preserving Preview",()=>{
 const config=JSON.parse(readFileSync(new URL("../vercel.json",import.meta.url),"utf8"));
 assert.equal(config.git.deploymentEnabled["audit/peos-integrated-91-92-0009-20261210"],false);
 assert.equal(config.git.deploymentEnabled["audit/peos-publisher-v4-pg19-20261210"],false);
 assert.equal(config.git.deploymentEnabled["audit/peos-reconcile-publisher-v4-0009-20261210"],false);
 assert.equal(config.git.deploymentEnabled.development,false);
 assert.equal(config.git.deploymentEnabled.main,false);
 assert.equal(config.git.deploymentEnabled.preview,true);
 assert.equal(config.git.deploymentEnabled["**"],undefined);
 assert.equal(config.ignoreCommand,"bash scripts/vercel/ignore-build-step.sh");
});