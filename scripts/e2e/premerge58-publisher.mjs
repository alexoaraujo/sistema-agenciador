import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const repo = "alexoaraujo/sistema-agenciador";
const owner = "alexoaraujo";
const actor = 325264809;
const workflow = ".github/workflows/peos-premerge58-live-e2e.yml";
const candidateBranch = "audit/peos-p2-project-adaptation-20261207";
const context = "auth0-neon-e2e";
const marker = "PASS_PREMERGE58_E2E_AND_CLEANUP";
const manifest = JSON.parse(readFileSync(new URL("./premerge58-manifest.json", import.meta.url), "utf8"));
const ciNames = [
  "Agency P2 direct runtime preflight",
  "Agency Neon concurrency preflight",
  "PEOS protected post-merge Neon probes",
  "Workflow Lint",
  "Agency combined protected Auth0 E2E",
  "Foundation CI",
  "Agency custody vulnerability audit",
  "PEOS protected post-merge Preview E2E",
  "Agency backup contract",
  "P0 financial concurrency and recovery",
];
const contractSteps = [
  "Test trusted controller without credentials",
  "Verify real Chromium redirects without external credentials",
];
const preflightSteps = ["Verify exact candidate overlay and protected Environment"];
const liveSteps = [
  "Initialize private runner paths",
  "Install pinned browser tooling before loading external credentials",
  "Verify trusted executor and exact native approval",
  "Attest fresh disposable Neon branch and endpoint",
  "Attest exact READY deployment, immutable origin and Preview settings",
  "Obtain short-lived Trusted Sources token",
  "Real Auth0 login, five CRUD APIs, logout and expiration",
  "Delete only the temporary Auth0 identity of this run",
  "Re-attest disposable Neon branch and endpoint after Auth0 cleanup",
  "Postcheck exact main and Preview alias",
  "Remove local ephemeral token and identity files",
  "Emit exact E2E and cleanup success attestation",
];
const need = (value, code) => { if (!value) throw Error(code); };
const sha = value => typeof value === "string" && /^[a-f0-9]{40}$/.test(value);
const id = value => Number.isSafeInteger(value) && value > 0;

function validateInputs(e, checkout) {
  const executor = e.EXECUTOR_SHA;
  const head = e.CANDIDATE_HEAD;
  const merge = e.APPROVED_SHA;
  const tree = e.CANDIDATE_TREE;
  need([executor, head, merge, tree].every(sha) && new Set([executor, head, merge]).size === 3,
    "PUBLISHER_SHA_INPUT_REJECTED");
  need(executor === checkout && executor === e.GITHUB_SHA && executor === e.GITHUB_WORKFLOW_SHA,
    "PUBLISHER_EXECUTOR_SHA_REJECTED");
  need(
    e.GITHUB_REPOSITORY === repo &&
    e.GITHUB_EVENT_NAME === "workflow_dispatch" &&
    e.GITHUB_REF === "refs/heads/main" &&
    e.GITHUB_WORKFLOW_REF === repo + "/" + workflow + "@refs/heads/main" &&
    e.GITHUB_RUN_ATTEMPT === "1" &&
    e.GITHUB_ACTOR_ID === String(actor) &&
    e.GITHUB_ACTOR === owner &&
    e.GITHUB_TRIGGERING_ACTOR === owner &&
    e.CANDIDATE_PR === "premerge58" &&
    /^[1-9][0-9]*$/.test(e.GITHUB_RUN_ID || "") &&
    id(Number(e.GITHUB_RUN_ID)) &&
    /^dpl_[A-Za-z0-9]+$/.test(e.DEPLOYMENT_ID || ""),
    "PUBLISHER_EXECUTOR_SCOPE_REJECTED",
  );
  need(
    e.CONTRACT_RESULT === "success" &&
    e.PREFLIGHT_RESULT === "success" &&
    e.LIVE_E2E_RESULT === "success" &&
    e.LIVE_E2E_ATTESTATION === marker,
    "PUBLISHER_UPSTREAM_EVIDENCE_MISSING",
  );
  need(
    manifest.repository === repo &&
    manifest.pr === 58 &&
    manifest.reviewed_head === head &&
    Array.isArray(manifest.files) &&
    manifest.files.length === 17 &&
    new Set(manifest.files.map(x => x.path)).size === 17 &&
    manifest.files.every(x => x.mode === "100644" && x.type === "blob" && sha(x.sha)),
    "PUBLISHER_MANIFEST_REJECTED",
  );
}

function verifyRun(run, e) {
  need(
    run?.id === Number(e.GITHUB_RUN_ID) &&
    run.run_attempt === 1 &&
    run.event === "workflow_dispatch" &&
    run.head_branch === "main" &&
    run.head_sha === e.EXECUTOR_SHA &&
    run.path === workflow &&
    run.repository?.full_name === repo &&
    run.head_repository?.full_name === repo &&
    run.actor?.id === actor &&
    run.triggering_actor?.id === actor &&
    run.status === "in_progress",
    "PUBLISHER_RUN_IDENTITY_REJECTED",
  );
}

function verifyJob(page, name, e, expectedSteps) {
  need(Array.isArray(page?.jobs) && page.total_count === page.jobs.length,
    "PUBLISHER_JOB_INVENTORY_INCOMPLETE");
  const matches = page.jobs.filter(job => job.name === name);
  need(matches.length === 1, "PUBLISHER_REQUIRED_JOB_MISSING");
  const job = matches[0];
  need(
    job.run_id === Number(e.GITHUB_RUN_ID) &&
    job.run_attempt === 1 &&
    job.head_sha === e.EXECUTOR_SHA &&
    job.status === "completed" &&
    job.conclusion === "success",
    "PUBLISHER_REQUIRED_JOB_NOT_SUCCESS",
  );
  for (const stepName of expectedSteps) {
    const rows = (job.steps || []).filter(step => step.name === stepName);
    need(rows.length === 1 && rows[0].status === "completed" && rows[0].conclusion === "success",
      "PUBLISHER_REQUIRED_STEP_NOT_SUCCESS");
  }
  return job;
}

function verifyJobs(page, e) {
  verifyJob(page, "contract", e, contractSteps);
  verifyJob(page, "preflight", e, preflightSteps);
  verifyJob(page, "live-e2e", e, liveSteps);
}

function verifyCandidate(pr, current, merge, e) {
  need(
    current?.ref === "refs/heads/main" &&
    current.object?.sha === e.EXECUTOR_SHA &&
    pr?.number === 58 &&
    pr.state === "open" &&
    pr.draft === true &&
    pr.merged === false &&
    pr.mergeable === true &&
    pr.base?.ref === "main" &&
    pr.base?.sha === e.EXECUTOR_SHA &&
    pr.base?.repo?.full_name === repo &&
    pr.head?.ref === candidateBranch &&
    pr.head?.sha === e.CANDIDATE_HEAD &&
    pr.head?.repo?.full_name === repo &&
    pr.merge_commit_sha === e.APPROVED_SHA,
    "PUBLISHER_CANDIDATE_IDENTITY_REJECTED",
  );
  need(
    merge?.sha === e.APPROVED_SHA &&
    merge.tree?.sha === e.CANDIDATE_TREE &&
    JSON.stringify(merge.parents?.map(parent => parent.sha)) ===
      JSON.stringify([e.EXECUTOR_SHA, e.CANDIDATE_HEAD]),
    "PUBLISHER_SYNTHETIC_MERGE_REJECTED",
  );
}

function verifyCI(page, e) {
  need(Array.isArray(page?.workflow_runs) && page.total_count === page.workflow_runs.length,
    "PUBLISHER_CI_INVENTORY_INCOMPLETE");
  for (const name of ciNames) {
    const rows = page.workflow_runs.filter(run => run.name === name);
    need(
      rows.length === 1 &&
      rows[0].head_sha === e.CANDIDATE_HEAD &&
      rows[0].head_branch === candidateBranch &&
      rows[0].event === "pull_request" &&
      rows[0].repository?.full_name === repo &&
      rows[0].head_repository?.full_name === repo &&
      rows[0].status === "completed" &&
      rows[0].conclusion === "success" &&
      id(rows[0].id),
      "PUBLISHER_REQUIRED_CI_NOT_SUCCESS",
    );
  }
}

function verifyStatusReadback(created, combined, head, target) {
  need(
    id(created?.id) &&
    created.state === "success" &&
    created.context === context &&
    created.target_url === target &&
    combined?.sha === head &&
    combined.repository?.full_name === repo &&
    Array.isArray(combined.statuses) &&
    combined.total_count === combined.statuses.length,
    "PUBLISHER_STATUS_READBACK_REJECTED",
  );
  const rows = combined.statuses.filter(row =>
    row.id === created.id &&
    row.context === context &&
    row.state === "success" &&
    row.target_url === target,
  );
  need(rows.length === 1, "PUBLISHER_STATUS_NOT_UNIQUE");
}

function selftest() {
  const a = "a".repeat(40), h = manifest.reviewed_head, m = "c".repeat(40), t = "d".repeat(40);
  const e = {
    EXECUTOR_SHA: a, CANDIDATE_HEAD: h, APPROVED_SHA: m, CANDIDATE_TREE: t,
    GITHUB_SHA: a, GITHUB_WORKFLOW_SHA: a, GITHUB_REPOSITORY: repo,
    GITHUB_EVENT_NAME: "workflow_dispatch", GITHUB_REF: "refs/heads/main",
    GITHUB_WORKFLOW_REF: repo + "/" + workflow + "@refs/heads/main",
    GITHUB_RUN_ATTEMPT: "1", GITHUB_ACTOR_ID: String(actor), GITHUB_ACTOR: owner,
    GITHUB_TRIGGERING_ACTOR: owner, GITHUB_RUN_ID: "42", CANDIDATE_PR: "premerge58",
    DEPLOYMENT_ID: "dpl_Test", CONTRACT_RESULT: "success", PREFLIGHT_RESULT: "success",
    LIVE_E2E_RESULT: "success", LIVE_E2E_ATTESTATION: marker,
  };
  const run = {
    id: 42, run_attempt: 1, event: "workflow_dispatch", head_branch: "main", head_sha: a,
    path: workflow, repository: { full_name: repo }, head_repository: { full_name: repo },
    actor: { id: actor }, triggering_actor: { id: actor }, status: "in_progress",
  };
  const job = (name, steps) => ({
    name, run_id: 42, run_attempt: 1, head_sha: a, status: "completed", conclusion: "success",
    steps: steps.map((step, index) => ({ name: step, number: index + 1, status: "completed", conclusion: "success" })),
  });
  const jobs = { total_count: 3, jobs: [
    job("contract", contractSteps), job("preflight", preflightSteps), job("live-e2e", liveSteps),
  ] };
  const pr = {
    number: 58, state: "open", draft: true, merged: false, mergeable: true,
    base: { ref: "main", sha: a, repo: { full_name: repo } },
    head: { ref: candidateBranch, sha: h, repo: { full_name: repo } },
    merge_commit_sha: m,
  };
  const current = { ref: "refs/heads/main", object: { sha: a } };
  const merge = { sha: m, tree: { sha: t }, parents: [{ sha: a }, { sha: h }] };
  const ci = {
    total_count: ciNames.length,
    workflow_runs: ciNames.map((name, index) => ({
      id: index + 1, name, head_sha: h, head_branch: candidateBranch, event: "pull_request",
      repository: { full_name: repo }, head_repository: { full_name: repo },
      status: "completed", conclusion: "success",
    })),
  };
  const created = { id: 12, state: "success", context, target_url: "https://github.com/" + repo + "/actions/runs/42" };
  const combined = { sha: h, repository: { full_name: repo }, total_count: 1, statuses: [{ ...created }] };
  validateInputs(e, a);
  verifyRun(run, e);
  verifyJobs(jobs, e);
  verifyCandidate(pr, current, merge, e);
  verifyCI(ci, e);
  verifyStatusReadback(created, combined, h, created.target_url);
  const bad = [
    () => validateInputs({ ...e, GITHUB_REF: "refs/heads/other" }, a),
    () => validateInputs({ ...e, LIVE_E2E_ATTESTATION: "" }, a),
    () => verifyRun({ ...run, actor: { id: 1 } }, e),
    () => verifyRun({ ...run, run_attempt: 2 }, e),
    () => verifyRun({ ...run, path: ".github/workflows/untrusted.yml" }, e),
    () => verifyJobs({ ...jobs, total_count: 4 }, e),
    () => verifyJobs({ ...jobs, jobs: jobs.jobs.map(x => x.name === "live-e2e" ? { ...x, conclusion: "failure" } : x) }, e),
    () => verifyJobs({ ...jobs, jobs: jobs.jobs.map(x => x.name === "live-e2e" ? { ...x, steps: x.steps.map(s => s.name === liveSteps[7] ? { ...s, conclusion: "skipped" } : s) } : x) }, e),
    () => verifyCandidate({ ...pr, draft: false }, current, merge, e),
    () => verifyCandidate(pr, { ...current, object: { sha: h } }, merge, e),
    () => verifyCandidate(pr, current, { ...merge, parents: [{ sha: h }, { sha: a }] }, e),
    () => verifyCI({ ...ci, workflow_runs: ci.workflow_runs.slice(1), total_count: ciNames.length - 1 }, e),
    () => verifyCI({ ...ci, workflow_runs: ci.workflow_runs.map((x, i) => i === 0 ? { ...x, conclusion: "skipped" } : x) }, e),
    () => verifyStatusReadback({ ...created, state: "failure" }, combined, h, created.target_url),
    () => verifyStatusReadback(created, { ...combined, sha: m }, h, created.target_url),
  ];
  for (const invalid of bad) assert.throws(invalid);
  console.log(JSON.stringify({
    result: "PASS_PREMERGE58_PUBLISHER_OFFLINE_CONTRACT_ONLY",
    positive: 6,
    negative: bad.length,
  }));
}

async function api(path, token, method = "GET", body = undefined) {
  need(typeof token === "string" && token.length > 0 && !/\s/.test(token), "PUBLISHER_TOKEN_MISSING");
  const response = await fetch("https://api.github.com/repos/" + repo + path, {
    method,
    headers: {
      authorization: "Bearer " + token,
      accept: "application/vnd.github+json",
      "x-github-api-version": "2022-11-28",
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  need(response.status >= 200 && response.status < 300, "PUBLISHER_GITHUB_API_" + response.status);
  return response.json();
}

async function publish() {
  const e = process.env;
  const checkout = execFileSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
  }).trim();
  validateInputs(e, checkout);
  const token = e.GH_TOKEN;
  const runPath = "/actions/runs/" + e.GITHUB_RUN_ID;
  const [run, jobs, pr, current, merge, ci] = await Promise.all([
    api(runPath, token),
    api(runPath + "/jobs?per_page=100", token),
    api("/pulls/58", token),
    api("/git/ref/heads/main", token),
    api("/git/commits/" + e.APPROVED_SHA, token),
    api("/actions/runs?event=pull_request&head_sha=" + e.CANDIDATE_HEAD + "&per_page=100", token),
  ]);
  verifyRun(run, e);
  verifyJobs(jobs, e);
  verifyCandidate(pr, current, merge, e);
  verifyCI(ci, e);
  const target = "https://github.com/" + repo + "/actions/runs/" + e.GITHUB_RUN_ID;
  const before = await api("/commits/" + e.CANDIDATE_HEAD + "/status?per_page=100", token);
  need(
    before?.sha === e.CANDIDATE_HEAD &&
    before.repository?.full_name === repo &&
    Array.isArray(before.statuses) &&
    before.total_count === before.statuses.length,
    "PUBLISHER_PREVIOUS_STATUS_INVENTORY_INCOMPLETE",
  );
  need(
    !before.statuses.some(row => row.context === context && row.state === "success"),
    "PUBLISHER_PRIOR_SUCCESS_ALREADY_EXISTS",
  );
  const created = await api("/statuses/" + e.CANDIDATE_HEAD, token, "POST", {
    state: "success",
    context,
    description: "PR58 Auth0 and Neon Live E2E plus cleanup verified",
    target_url: target,
  });
  const after = await api("/commits/" + e.CANDIDATE_HEAD + "/status?per_page=100", token);
  verifyStatusReadback(created, after, e.CANDIDATE_HEAD, target);
  console.log("PASS_PREMERGE58_PROTECTED_ADMISSION_PUBLISHED");
  console.log("PREMERGE58_HEAD_SHA: " + e.CANDIDATE_HEAD);
  console.log("PREMERGE58_ADMISSION_STATUS_ID: " + created.id);
  console.log("PREMERGE58_ADMISSION_TARGET: " + target);
}

try {
  const mode = process.argv[2];
  if (mode === "selftest") selftest();
  else if (mode === "publish") await publish();
  else throw Error("PUBLISHER_MODE_REJECTED");
} catch (error) {
  const reason = /^[A-Z0-9_]{1,100}$/.test(error?.message || "")
    ? error.message
    : "PUBLISHER_READBACK_FAILED";
  console.error("HOLD " + reason);
  process.exitCode = 1;
}
