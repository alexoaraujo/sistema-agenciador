import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {dirname, resolve} from "node:path";
import test from "node:test";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const script = resolve(root, "scripts/vercel/ignore-build-step.sh");

function run({projectId = "", environment = "", branch = "", sha = ""} = {}) {
  const result = spawnSync("bash", [script], {
    cwd: root,
    env: {
      PATH: process.env.PATH ?? "/usr/bin:/bin",
      VERCEL_PROJECT_ID: projectId,
      VERCEL_ENV: environment,
      VERCEL_GIT_COMMIT_REF: branch,
      VERCEL_GIT_COMMIT_SHA: sha,
    },
    encoding: "utf8",
  });
  assert.equal(result.error, undefined, result.error?.message);
  return result;
}

test("P2 builds only the designated main-aligned Preview branch", () => {
  const result = run({projectId: "prj_I7D83LpNZQRk3i2ljbeiCFNqTCkx", environment: "preview", branch: "peos-postmerge-preview-main-20261208", sha: "9bcbfaa9e6d533157d86c74b9fe4665c5bb51204"});
  assert.equal(result.status, 1);
  assert.match(result.stdout, /allow exact main-SHA Preview/);
});

test("P2 skips every other Preview branch", () => {
  const result = run({projectId: "prj_I7D83LpNZQRk3i2ljbeiCFNqTCkx", environment: "preview", branch: "audit/peos-vercel-ignore-build-guard-20261208"});
  assert.equal(result.status, 0);
});

test("P2 rejects the designated branch when its commit SHA differs", () => {
  const result = run({projectId: "prj_I7D83LpNZQRk3i2ljbeiCFNqTCkx", environment: "preview", branch: "peos-postmerge-preview-main-20261208", sha: "0000000000000000000000000000000000000000"});
  assert.equal(result.status, 0);
  assert.match(result.stdout, /skip non-authorized branch or environment/);
});

test("P2 rejects the designated branch when its commit SHA is missing", () => {
  const result = run({projectId: "prj_I7D83LpNZQRk3i2ljbeiCFNqTCkx", environment: "preview", branch: "peos-postmerge-preview-main-20261208"});
  assert.equal(result.status, 0);
  assert.match(result.stdout, /skip non-authorized branch or environment/);
});

test("P2 blocks Production even on main", () => {
  const result = run({projectId: "prj_I7D83LpNZQRk3i2ljbeiCFNqTCkx", environment: "production", branch: "main"});
  assert.equal(result.status, 0);
});

test("original project keeps Preview deployments", () => {
  const result = run({projectId: "prj_3vdcS8oG8Hp0UGdbFt6fgWbbeiEP", environment: "preview", branch: "feature/example"});
  assert.equal(result.status, 1);
});

test("original project still blocks Production", () => {
  const result = run({projectId: "prj_3vdcS8oG8Hp0UGdbFt6fgWbbeiEP", environment: "production", branch: "main"});
  assert.equal(result.status, 0);
});

test("unknown or missing project identity fails closed", () => {
  assert.equal(run({projectId: "prj_unknown", environment: "preview", branch: "feature"}).status, 0);
  assert.equal(run({environment: "preview", branch: "feature"}).status, 0);
});
