import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {readFile} from "node:fs/promises";

const workflow = await readFile(
  new URL("../.github/workflows/peos-protected-admission.yml", import.meta.url),
  "utf8",
);
const publisher = await readFile(
  new URL("../scripts/validation/peos-protected-admission.mjs", import.meta.url),
  "utf8",
);

test("pull requests execute a credential-free contract job before the publisher", () => {
  assert.match(workflow, /^on:\n  pull_request:/m);
  assert.match(workflow, /  workflow_dispatch:\n/);
  assert.match(workflow, /  protected-admission-controller:\n    name: peos-protected-admission-controller\n    needs: contract/);
  const contract = workflow.match(/  contract:\n([\s\S]*?)\n  protected-admission-controller:/)?.[1];
  assert.ok(contract, "contract job must exist");
  assert.match(contract, /permissions:\n      contents: read/);
  assert.doesNotMatch(contract, /\$\{\{\s*(?:secrets|vars)\./);
  assert.doesNotMatch(contract, /\benvironment:/);
  assert.match(contract, /node --test test\/peos-protected-admission-contract\.test\.mjs/);
});

test("the publisher remains main-only, verify-only, and staging-status-only", () => {
  const controller = workflow.match(/  protected-admission-controller:\n([\s\S]*)$/)?.[1];
  assert.ok(controller, "protected controller job must exist");
  assert.match(controller, /if: github\.event_name == 'workflow_dispatch' && github\.ref == 'refs\/heads\/main' && github\.repository == 'alexoaraujo\/sistema-agenciador'/);
  assert.match(controller, /environment: AGENCY-Protected-Admission-Publisher/);
  assert.match(publisher, /context="peos-protected-admission-staging"/);
  assert.match(publisher, /mode==="verify-only"/);
  assert.match(publisher, /permissions:\{statuses:"write"\}/);
  assert.doesNotMatch(publisher, /context\s*=\s*["']peos-protected-admission["']/);
  assert.doesNotMatch(publisher, /contents\s*:\s*["']write["']/);
  assert.doesNotMatch(publisher, /\/pulls\/[^\s"']+\/merge/);
});

test("publisher and evidence verifiers pass synthetic positive and negative cases offline", () => {
  const env = {...process.env};
  for (const key of [
    "GH_TOKEN",
    "PEOS_APP_PRIVATE_KEY",
    "PEOS_APP_ID",
    "PEOS_INSTALLATION_ID",
    "PEOS_PROFILE_JSON",
  ]) delete env[key];

  const publisherOutput = execFileSync(
    process.execPath,
    ["scripts/validation/peos-protected-admission.mjs", "selftest"],
    {encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env},
  );
  const publisherReport = JSON.parse(publisherOutput.trim());
  assert.equal(publisherReport.valid, 2);
  assert.ok(publisherReport.rejected >= 20);

  const evidenceOutput = execFileSync(
    process.execPath,
    ["scripts/validation/peos-protected-evidence.mjs", "selftest"],
    {encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env},
  );
  const evidenceReport = JSON.parse(evidenceOutput.trim());
  assert.equal(evidenceReport.valid, 1);
  assert.ok(evidenceReport.rejected >= 20);
});
