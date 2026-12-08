import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import test from "node:test";
import {reviewedCandidate} from "../scripts/e2e/combined-candidates.mjs";

test("main-only postmerge admission selftest rejects invalid bindings", () => {
  const output = execFileSync(process.execPath, ["scripts/e2e/peos-p2-main-admission.mjs", "selftest"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"]
  });
  assert.match(output, /PASS_MAIN_ONLY_POSTMERGE_ADMISSION_CONTRACT/);
});

test("Preview state classification separates intentional API disable, lease drift and technical failures", () => {
  const output = execFileSync(process.execPath, ["scripts/e2e/peos-p2-main-admission.mjs", "selftest"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"]
  });
  assert.match(output, /PASS_MAIN_PREVIEW_STATE_CLASSIFICATION/);
  assert.match(output, /PEOS_CLASSIFICATION: API_DISABLED_AFTER_VALIDATION/);
});

test("postmerge browser candidate is pinned to the exact P2 branch origin", () => {
  const candidate = reviewedCandidate("postmerge");
  assert.equal(candidate.branch, "peos-postmerge-preview-main-20261208");
  assert.equal(candidate.environment, "AGENCY-P2-PostMerge-E2E");
  assert.equal(candidate.origin, "https://sistema-agenciador-peos-p2-git-peos-postmerge-previ-4d4230-aoa4.vercel.app");
  assert.throws(() => reviewedCandidate("unreviewed"));
});
