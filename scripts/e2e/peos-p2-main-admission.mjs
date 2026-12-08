import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {appendFileSync} from "node:fs";

const repo = "alexoaraujo/sistema-agenciador";
const project = "prj_I7D83LpNZQRk3i2ljbeiCFNqTCkx";
const team = "team_oZwyOnhX8Gfx4JNflFubUelo";
const previewBranch = "peos-postmerge-preview-main-20261208";
const previewOrigin = "https://sistema-agenciador-peos-p2-git-peos-postmerge-previ-4d4230-aoa4.vercel.app";
const e2eEnvironment = "AGENCY-P2-PostMerge-E2E";
const probeEnvironment = "AGENCY-P2-PostMerge-Probe";
const e2eWorkflow = repo + "/.github/workflows/peos-p2-main-e2e.yml@refs/heads/main";
const probeWorkflow = repo + "/.github/workflows/peos-p2-main-probes.yml@refs/heads/main";
const shaPattern = /^[a-f0-9]{40}$/;
const deploymentPattern = /^dpl_[A-Za-z0-9]+$/;
const need = (ok, code) => { if (!ok) throw new Error(code); };

function inputs(e, checkout, probe = false) {
  const workflow = probe ? probeWorkflow : e2eWorkflow;
  const candidate = probe ? "main-probe" : "postmerge";
  need(
    e.GITHUB_REPOSITORY === repo &&
    e.GITHUB_EVENT_NAME === "workflow_dispatch" &&
    e.GITHUB_REF === "refs/heads/main" &&
    e.GITHUB_WORKFLOW_REF === workflow,
    "MAIN_EXECUTOR_SCOPE_REJECTED"
  );
  need(
    shaPattern.test(e.APPROVED_SHA || "") &&
    e.APPROVED_SHA === e.GITHUB_SHA &&
    e.APPROVED_SHA === e.GITHUB_WORKFLOW_SHA &&
    e.APPROVED_SHA === checkout,
    "MAIN_EXECUTOR_SHA_REJECTED"
  );
  need(e.CANDIDATE_PR === candidate, "MAIN_EXECUTOR_MODE_REJECTED");
  if (!probe) need(deploymentPattern.test(e.DEPLOYMENT_ID || ""), "MAIN_DEPLOYMENT_INPUT_REJECTED");
}

function protection(env, policies, expectedName) {
  const rules = env?.protection_rules;
  need(
    Array.isArray(rules) &&
    rules.every(r => r && ["required_reviewers", "branch_policy"].includes(r.type)) &&
    rules.filter(r => r.type === "branch_policy").length <= 1,
    "MAIN_ENV_UNKNOWN_OR_DUPLICATE_PROTECTION"
  );
  const reviewers = rules.filter(r => r.type === "required_reviewers");
  const reviewer = reviewers[0];
  need(
    env?.name === expectedName &&
    env.can_admins_bypass === false &&
    reviewers.length === 1 &&
    reviewer.prevent_self_review === false &&
    reviewer.reviewers?.length === 1 &&
    reviewer.reviewers[0].type === "User" &&
    reviewer.reviewers[0].reviewer?.id === 325264809 &&
    env.deployment_branch_policy?.custom_branch_policies === true &&
    env.deployment_branch_policy?.protected_branches === false,
    "MAIN_ENVIRONMENT_PROTECTION_REJECTED"
  );
  need(
    policies?.total_count === 1 &&
    policies.branch_policies?.length === 1 &&
    policies.branch_policies[0].name === "main" &&
    policies.branch_policies[0].type === "branch",
    "MAIN_ONLY_BRANCH_POLICY_REJECTED"
  );
}

function binding(e, completion = false, now = Date.now()) {
  need(
    e.APP_BASE_URL === previewOrigin &&
    e.ENV_APPROVED_SHA === e.APPROVED_SHA &&
    e.ENV_DEPLOYMENT_ID === e.DEPLOYMENT_ID,
    "MAIN_PREVIEW_ENV_BINDING_REJECTED"
  );
  const branch = e.AGENCY_P2_BRANCH_ID || "";
  const endpoint = e.AGENCY_P2_ENDPOINT_ID || "";
  const host = e.AGENCY_P2_DB_HOST || "";
  const expiryText = e.AGENCY_P2_LEASE_EXPIRES_AT || "";
  const expiry = Date.parse(expiryText);
  need(
    /^br-[a-z0-9-]{8,60}$/.test(branch) &&
    branch !== "br-muddy-sound-b6kuslay" &&
    /^ep-[a-z0-9-]{8,60}$/.test(endpoint) &&
    host === endpoint + ".c-2.sa-east-1.aws.neon.tech" &&
    Number.isFinite(expiry) &&
    /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(expiryText) &&
    new Date(expiry).toISOString() === expiryText.replace("Z", ".000Z") &&
    expiry - now > (completion ? 5 : 45) * 60_000 &&
    expiry - now <= 24 * 60 * 60_000,
    "MAIN_NEON_LEASE_BINDING_REJECTED"
  );
}

function deploymentOrigin(host) {
  return typeof host === "string" &&
    /^sistema-agenciador-peos-p2-[a-z0-9]{6,32}-aoa4\.vercel\.app$/.test(host)
    ? "https://" + host
    : null;
}

function deployment(d, aliases, e) {
  need(
    d?.id === e.DEPLOYMENT_ID &&
    d.projectId === project &&
    (d.target === null || d.target === "preview") &&
    d.readyState === "READY" &&
    d.meta?.githubCommitSha === e.APPROVED_SHA &&
    d.meta?.githubCommitRef === previewBranch,
    "MAIN_EXACT_READY_PREVIEW_REJECTED"
  );
  need(
    Array.isArray(aliases?.aliases) &&
    aliases.aliases.some(x => (typeof x === "string" ? x : x.alias) === new URL(previewOrigin).hostname),
    "MAIN_PREVIEW_BRANCH_ALIAS_REJECTED"
  );
}

function immutableOrigin(d, lookup, e) {
  const origin = deploymentOrigin(d?.url);
  need(
    origin &&
    d.id === e.DEPLOYMENT_ID &&
    lookup?.id === d.id &&
    lookup.url === d.url &&
    lookup.projectId === project &&
    (lookup.target === null || lookup.target === "preview") &&
    lookup.readyState === "READY" &&
    lookup.meta?.githubCommitSha === e.APPROVED_SHA &&
    lookup.meta?.githubCommitRef === previewBranch,
    "MAIN_IMMUTABLE_DEPLOYMENT_ORIGIN_REJECTED"
  );
  return origin;
}

function variable(branchEnv, key, expected, typeCheck, mismatchCode) {
  const matches = branchEnv.filter(x =>
    x.key === key &&
    x.gitBranch === previewBranch &&
    x.target?.length === 1 &&
    x.target[0] === "preview"
  );
  need(matches.length === 1, "MAIN_PREVIEW_VARIABLE_MISSING_OR_DUPLICATE_" + key);
  if (expected !== undefined) {
    need(matches[0].value === expected, mismatchCode || "MAIN_PREVIEW_VARIABLE_VALUE_REJECTED_" + key);
  }
  if (typeCheck) need(typeCheck.includes(matches[0].type), "MAIN_PREVIEW_VARIABLE_TYPE_REJECTED_" + key);
  return matches[0];
}

function classifyOperationalApi(value) {
  if (value === "false") return "API_DISABLED_AFTER_VALIDATION";
  if (value === "true") return "LIVE_E2E_ENABLED";
  need(false, "MAIN_PREVIEW_API_STATE_INVALID");
}

function classifyFailure(code) {
  if (code === "HOLD_API_DISABLED_AFTER_VALIDATION") return "API_DISABLED_AFTER_VALIDATION";
  if (code === "HOLD_PREVIEW_LEASE_BINDING_MISMATCH") return "PREVIEW_LEASE_BINDING_MISMATCH";
  if (
    code.startsWith("MAIN_PREVIEW_VARIABLE_") ||
    code.startsWith("MAIN_PREVIEW_ENV_BINDING_") ||
    code.startsWith("MAIN_NEON_LEASE_BINDING_")
  ) return "PREVIEW_CONFIGURATION_MISMATCH";
  return "TECHNICAL_FAILURE";
}

function configVariables(all, e) {
  const api = variable(all, "AGENCY_OPERATIONAL_API_ENABLED", undefined, ["plain"]);
  const apiState = classifyOperationalApi(api.value);
  if (apiState === "API_DISABLED_AFTER_VALIDATION") {
    console.log("PEOS_CLASSIFICATION: API_DISABLED_AFTER_VALIDATION");
    need(false, "HOLD_API_DISABLED_AFTER_VALIDATION");
  }

  for (const [key, value] of Object.entries({
    APP_BASE_URL: previewOrigin,
    AGENCY_OPERATIONAL_APPROVED_SHA: e.APPROVED_SHA,
    AGENCY_OPERATIONAL_BRANCH_ID: e.AGENCY_P2_BRANCH_ID,
    AGENCY_OPERATIONAL_ENDPOINT_ID: e.AGENCY_P2_ENDPOINT_ID,
    AGENCY_OPERATIONAL_DB_HOST: e.AGENCY_P2_DB_HOST,
    AGENCY_DB_HOST: e.AGENCY_P2_DB_HOST
  })) variable(all, key, value);

  variable(
    all,
    "AGENCY_OPERATIONAL_LEASE_EXPIRES_AT",
    e.AGENCY_P2_LEASE_EXPIRES_AT,
    undefined,
    "HOLD_PREVIEW_LEASE_BINDING_MISMATCH"
  );
  variable(all, "AUTH0_DOMAIN", "web-sistema-agenciador.us.auth0.com");
  variable(all, "AUTH0_ISSUER", "https://web-sistema-agenciador.us.auth0.com/");
  variable(all, "AGENCY_OWNER_SUB");
  for (const key of ["AUTH0_CLIENT_ID", "AUTH0_CLIENT_SECRET", "AUTH0_SECRET", "DATABASE_URL"]) {
    variable(all, key, undefined, ["encrypted", "sensitive"]);
  }
}

async function get(url, token, code, github = false) {
  need(typeof token === "string" && token.length > 0, code + "_TOKEN_MISSING");
  const headers = { authorization: "Bearer " + token, accept: "application/json" };
  if (github) headers["x-github-api-version"] = "2022-11-28";
  const response = await fetch(url, {
    headers,
    redirect: "error",
    signal: AbortSignal.timeout(15_000)
  });
  need(response.ok, code + "_HTTP_" + response.status);
  return response.json();
}

async function github(e, probe = false) {
  const root = "https://api.github.com/repos/" + repo;
  const read = path => get(root + path, e.GH_TOKEN, "GITHUB_READ", true);
  const environment = probe ? probeEnvironment : e2eEnvironment;
  const [main, branchRef, env, policies] = await Promise.all([
    read("/git/ref/heads/main"),
    probe ? Promise.resolve(null) : read("/git/ref/heads/" + previewBranch),
    read("/environments/" + environment),
    read("/environments/" + environment + "/deployment-branch-policies?per_page=100")
  ]);
  need(main.ref === "refs/heads/main" && main.object?.sha === e.APPROVED_SHA, "MAIN_REF_MOVED");
  if (!probe) {
    need(
      branchRef?.ref === "refs/heads/" + previewBranch &&
      branchRef.object?.sha === e.APPROVED_SHA,
      "MAIN_PREVIEW_BRANCH_SHA_MISMATCH"
    );
  }
  protection(env, policies, environment);
  console.log(probe ? "PASS_MAIN_ONLY_PROBE_ENVIRONMENT" : "PASS_MAIN_ONLY_E2E_ENVIRONMENT_AND_PREVIEW_BRANCH");
  console.log("APPROVED_MAIN_SHA: " + e.APPROVED_SHA);
  if (!probe) console.log("PREVIEW_DEPLOYMENT_ID: " + e.DEPLOYMENT_ID);
}

async function vercel(e, completion = false) {
  binding(e, completion);
  const query = "?teamId=" + team;
  const root = "https://api.vercel.com";
  const read = path => get(root + path, e.VERCEL_READ_TOKEN, "VERCEL_READ");
  const [d, aliases, branchData] = await Promise.all([
    read("/v13/deployments/" + e.DEPLOYMENT_ID + query),
    read("/v2/deployments/" + e.DEPLOYMENT_ID + "/aliases" + query),
    read("/v9/projects/" + project + "/env" + query + "&gitBranch=" + encodeURIComponent(previewBranch) + "&decrypt=false")
  ]);
  deployment(d, aliases, e);
  need(Array.isArray(branchData.envs) && !branchData.pagination?.next, "MAIN_PREVIEW_ENV_INVENTORY_REJECTED");
  configVariables(branchData.envs, e);
  const deploymentUrlOrigin = immutableOrigin(d, await read("/v13/deployments/" + encodeURIComponent(d.url) + query), e);
  need(deploymentUrlOrigin !== null, "MAIN_IMMUTABLE_DEPLOYMENT_ORIGIN_REJECTED");
  if (completion) {
    need(e.BASE_URL === previewOrigin && e.POSTMERGE_VERIFIED_ORIGIN === previewOrigin, "MAIN_IMMUTABLE_BRANCH_ORIGIN_CHANGED");
  } else {
    need(typeof e.GITHUB_ENV === "string" && e.GITHUB_ENV.length > 0, "MAIN_RUNNER_ENV_MISSING");
    appendFileSync(e.GITHUB_ENV, "BASE_URL=" + previewOrigin + "\nPOSTMERGE_VERIFIED_ORIGIN=" + previewOrigin + "\n", { encoding: "utf8" });
  }
  console.log("PEOS_CLASSIFICATION: LIVE_E2E_ENABLED");
  console.log("PASS_MAIN_EXACT_READY_PREVIEW_AND_BRANCH_SCOPED_ENVIRONMENT");
  console.log("PASS_MAIN_IMMUTABLE_DEPLOYMENT_ORIGIN");
}

function selftest() {
  const now = Date.parse("2026-12-08T14:00:00Z");
  const sha = "a".repeat(40);
  assert.equal(classifyOperationalApi("false"), "API_DISABLED_AFTER_VALIDATION");
  assert.equal(classifyOperationalApi("true"), "LIVE_E2E_ENABLED");
  assert.throws(() => classifyOperationalApi("unknown"), /MAIN_PREVIEW_API_STATE_INVALID/);
  assert.equal(classifyFailure("HOLD_API_DISABLED_AFTER_VALIDATION"), "API_DISABLED_AFTER_VALIDATION");
  assert.equal(classifyFailure("HOLD_PREVIEW_LEASE_BINDING_MISMATCH"), "PREVIEW_LEASE_BINDING_MISMATCH");
  assert.equal(classifyFailure("MAIN_PREVIEW_VARIABLE_VALUE_REJECTED_APP_BASE_URL"), "PREVIEW_CONFIGURATION_MISMATCH");
  assert.equal(classifyFailure("VERCEL_READ_HTTP_403"), "TECHNICAL_FAILURE");
  const disabledApi = [{
    key: "AGENCY_OPERATIONAL_API_ENABLED",
    gitBranch: previewBranch,
    target: ["preview"],
    type: "plain",
    value: "false"
  }];
  assert.throws(
    () => configVariables(disabledApi, {APPROVED_SHA:sha}),
    error => error?.message === "HOLD_API_DISABLED_AFTER_VALIDATION"
  );
  assert.throws(
    () => variable([{
      key: "AGENCY_OPERATIONAL_LEASE_EXPIRES_AT",
      gitBranch: previewBranch,
      target: ["preview"],
      value: "2026-12-08T20:44:49Z"
    }], "AGENCY_OPERATIONAL_LEASE_EXPIRES_AT", "2026-12-08T23:44:49Z", undefined, "HOLD_PREVIEW_LEASE_BINDING_MISMATCH"),
    error => error?.message === "HOLD_PREVIEW_LEASE_BINDING_MISMATCH"
  );
  console.log("PASS_MAIN_PREVIEW_STATE_CLASSIFICATION");
  const e = {
    GITHUB_REPOSITORY: repo,
    GITHUB_EVENT_NAME: "workflow_dispatch",
    GITHUB_REF: "refs/heads/main",
    GITHUB_WORKFLOW_REF: e2eWorkflow,
    GITHUB_SHA: sha,
    GITHUB_WORKFLOW_SHA: sha,
    APPROVED_SHA: sha,
    CANDIDATE_PR: "postmerge",
    DEPLOYMENT_ID: "dpl_Synthetic",
    ENV_APPROVED_SHA: sha,
    ENV_DEPLOYMENT_ID: "dpl_Synthetic",
    APP_BASE_URL: previewOrigin,
    AGENCY_P2_BRANCH_ID: "br-synthetic-123",
    AGENCY_P2_ENDPOINT_ID: "ep-synthetic-123",
    AGENCY_P2_DB_HOST: "ep-synthetic-123.c-2.sa-east-1.aws.neon.tech",
    AGENCY_P2_LEASE_EXPIRES_AT: "2026-12-08T16:00:00Z"
  };
  inputs(e, sha, false);
  binding(e, false, now);
  const env = {
    name: e2eEnvironment,
    can_admins_bypass: false,
    protection_rules: [{type:"required_reviewers",prevent_self_review:false,reviewers:[{type:"User",reviewer:{id:325264809}}]}],
    deployment_branch_policy: {custom_branch_policies:true,protected_branches:false}
  };
  const policies = {total_count:1,branch_policies:[{name:"main",type:"branch"}]};
  protection(env, policies, e2eEnvironment);
  const d = {
    id:e.DEPLOYMENT_ID,
    url:"sistema-agenciador-peos-p2-abc123456-aoa4.vercel.app",
    projectId:project,
    target:null,
    readyState:"READY",
    meta:{githubCommitSha:sha,githubCommitRef:previewBranch}
  };
  const aliases = {aliases:[{alias:new URL(previewOrigin).hostname}]};
  deployment(d, aliases, e);
  assert.equal(immutableOrigin(d, {...d}, e), "https://" + d.url);
  let rejected = 0;
  const reject = fn => { assert.throws(fn); rejected += 1; };
  reject(() => inputs({...e,GITHUB_REF:"refs/heads/other"},sha,false));
  reject(() => inputs({...e,GITHUB_EVENT_NAME:"pull_request"},sha,false));
  reject(() => inputs({...e,GITHUB_WORKFLOW_SHA:"b".repeat(40)},sha,false));
  reject(() => inputs({...e,CANDIDATE_PR:"38"},sha,false));
  reject(() => binding({...e,ENV_APPROVED_SHA:"b".repeat(40)},false,now));
  reject(() => binding({...e,AGENCY_P2_BRANCH_ID:"br-muddy-sound-b6kuslay"},false,now));
  reject(() => binding({...e,AGENCY_P2_ENDPOINT_ID:"invalid-endpoint"},false,now));
  reject(() => binding({...e,AGENCY_P2_DB_HOST:"wrong"},false,now));
  reject(() => binding({...e,AGENCY_P2_LEASE_EXPIRES_AT:"2026-12-08T13:59:00Z"},false,now));
  reject(() => protection({...env,can_admins_bypass:true},policies,e2eEnvironment));
  reject(() => protection({...env,protection_rules:[]},policies,e2eEnvironment));
  reject(() => protection(env,{total_count:1,branch_policies:[{name:"*",type:"branch"}]},e2eEnvironment));
  reject(() => deployment({...d,target:"production"},aliases,e));
  reject(() => deployment({...d,readyState:"CANCELED"},aliases,e));
  reject(() => deployment({...d,meta:{...d.meta,githubCommitSha:"b".repeat(40)}},aliases,e));
  reject(() => deployment(d,{aliases:[]},e));
  reject(() => immutableOrigin(d,{...d,id:"dpl_Other"},e));
  reject(() => variable([], "APP_BASE_URL", previewOrigin));
  reject(() => variable([{key:"APP_BASE_URL",gitBranch:previewBranch,target:["production"],value:previewOrigin}], "APP_BASE_URL", previewOrigin));
  assert.equal(rejected,19);
  const probe = {...e,CANDIDATE_PR:"main-probe",GITHUB_WORKFLOW_REF:probeWorkflow};
  inputs(probe,sha,true);
  console.log(JSON.stringify({result:"PASS_MAIN_ONLY_POSTMERGE_ADMISSION_CONTRACT",rejected}));
}

try {
  const mode = process.argv[2];
  if (mode === "selftest") selftest();
  else {
    const e = process.env;
    const checkout = execFileSync("git", ["rev-parse", "HEAD"], {encoding:"utf8",stdio:["ignore","pipe","pipe"]}).trim();
    const probe = mode === "probe-inputs" || mode === "probe-github";
    inputs(e, checkout, probe);
    if (mode === "inputs" || mode === "probe-inputs") {
      console.log(probe ? "PASS_MAIN_ONLY_PROBE_INPUTS" : "PASS_MAIN_ONLY_E2E_INPUTS");
    } else if (mode === "github" || mode === "probe-github") await github(e, probe);
    else if (mode === "vercel" || mode === "vercel-completion") await vercel(e, mode === "vercel-completion");
    else need(false, "MAIN_ADMISSION_MODE_REJECTED");
  }
} catch (error) {
  const code = /^[A-Z0-9_]{1,100}$/.test(error?.message || "") ? error.message : "MAIN_ADMISSION_VALIDATION_FAILED";
  console.error("PEOS_CLASSIFICATION: " + classifyFailure(code));
  console.error("HOLD " + code);
  process.exitCode = 1;
}
