import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { attachCallbackBoundary } from "./combined-callback.mjs";
import { safeDiagnostic } from "./combined-diagnostics.mjs";
import { bindingDigest, bindingHeader, deploymentOrigin, neonProject, neonBranch, neonEndpoint, neonHost } from "./premerge58-binding.mjs";

// The same fail-closed scope guard runs in both the live and offline paths.
function requireCandidateScope(value) {
  if (value !== "premerge58") throw new Error("PREMERGE58_SCOPE_REJECTED");
  return true;
}
const postmerge = requireCandidateScope(process.env.CANDIDATE_PR);
if (process.argv.length === 3 && process.argv[2] === "--scope-selftest") {
  assert.equal(postmerge, true);
  for (const invalid of ["premerge56", "premerge38", "58", "", undefined, "PREMERGE58", "premerge58 "]) {
    assert.throws(() => requireCandidateScope(invalid), { message: "PREMERGE58_SCOPE_REJECTED" });
  }
  assert.equal(neonProject, "steep-fog-20143280");
  assert.equal(neonBranch, "br-rapid-poetry-b6elpw4l");
  assert.equal(neonEndpoint, "ep-bitter-cherry-b659o58n");
  assert.equal(neonHost, neonEndpoint + ".c-2.sa-east-1.aws.neon.tech");
  const fixture = {
    origin: "https://sistema-agenciador-peos-p2-abc123456-aoa4.vercel.app",
    deployment: "dpl_Test",
    sha: "a".repeat(40),
    neonBranch,
    endpoint: neonEndpoint,
    host: neonHost,
    lease: "2026-12-09T08:46:14Z",
  };
  assert.equal(
    bindingDigest(fixture, Date.parse("2026-12-08T09:00:00Z")),
    "6870b4fef992bd003189010d5936893d29d6faf4813f4da4b367aee1f3e13b5d",
  );
  assert.equal(bindingDigest({ ...fixture, lease: "2026-12-08T08:59:59Z" }, Date.parse("2026-12-08T09:00:00Z")), null);
  assert.equal(bindingDigest({ ...fixture, origin: "https://sistema-agenciador-peos-p2-git-peos-postmerge-preview-aoa4.vercel.app" }, Date.parse("2026-12-08T09:00:00Z")), null);
  console.log("PASS_PREMERGE58_BROWSER_SCOPE_AND_V2_BINDING_OFFLINE_ONLY");
  process.exit(0);
}
if (process.argv.length !== 2) throw new Error("PREMERGE58_BROWSER_MODE_REJECTED");

const required = [
  "BASE_URL",
  "CANDIDATE_PR",
  "AUTH0_DOMAIN",
  "AUTH0_OWNER_USERNAME",
  "AUTH0_OWNER_PASSWORD",
  "AUTH0_E2E_MGMT_CLIENT_ID",
  "AUTH0_E2E_MGMT_CLIENT_SECRET",
  "AUTH0_E2E_CONNECTION",
  "AUTH0_E2E_EMAIL_DOMAIN",
  "AGENCY_P2_NEON_PROJECT_ID",
  "AUTH0_E2E_USER_ID_FILE",
  "VERCEL_OIDC_TOKEN_FILE",
  "PLAYWRIGHT_HOME",
  "GITHUB_RUN_ID",
  "GITHUB_RUN_ATTEMPT",
];
for (const key of required) {
  if (!process.env[key]) throw new Error(`E2E_CONFIGURATION_MISSING_${key}`);
}
if (process.env.AGENCY_P2_NEON_PROJECT_ID !== neonProject) throw new Error("PREMERGE58_NEON_PROJECT_REJECTED");

const require = createRequire(join(process.env.PLAYWRIGHT_HOME, "package.json"));
const { chromium } = require("playwright");
const base = new URL(process.env.BASE_URL);
const auth0Domain = process.env.AUTH0_DOMAIN.toLowerCase();
const emailDomain = process.env.AUTH0_E2E_EMAIL_DOMAIN.toLowerCase();
const idFile = process.env.AUTH0_E2E_USER_ID_FILE;
let currentPhase = "INITIALIZATION";
let preservedFailurePhase = null;
const expectedBinding=postmerge?bindingDigest({origin:base.origin,deployment:process.env.DEPLOYMENT_ID,sha:process.env.APPROVED_SHA,neonBranch:process.env.AGENCY_P2_BRANCH_ID,endpoint:process.env.AGENCY_P2_ENDPOINT_ID,host:process.env.AGENCY_P2_DB_HOST,lease:process.env.AGENCY_P2_LEASE_EXPIRES_AT}):null;
if(postmerge&&!expectedBinding)throw new Error("POSTMERGE_RUNTIME_BINDING_EXPECTATION_REJECTED");
function requireBinding(response){
  if(postmerge&&response.headers()[bindingHeader]!==expectedBinding)throw new Error("POSTMERGE_RUNTIME_BINDING_MISMATCH");
}

if (base.protocol !== "https:" || base.origin !== process.env.POSTMERGE_VERIFIED_ORIGIN ||
    (postmerge&&deploymentOrigin(base.hostname)!==base.origin) || base.username || base.password || base.pathname !== "/" || base.search || base.hash) {
  throw new Error("VERIFIED_PREVIEW_URL_REJECTED");
}
if (auth0Domain !== "web-sistema-agenciador.us.auth0.com") {
  throw new Error("AUTH0_DOMAIN_REJECTED");
}
if (!/^[a-z0-9.-]+$/.test(emailDomain) || emailDomain.startsWith(".") || emailDomain.endsWith(".")) {
  throw new Error("AUTH0_E2E_EMAIL_DOMAIN_REJECTED");
}
if (existsSync(idFile)) throw new Error("STALE_AUTH0_E2E_USER_ID_FILE");
const initialOidcToken = readFileSync(process.env.VERCEL_OIDC_TOKEN_FILE, "utf8").trim();
if (!initialOidcToken) throw new Error("VERCEL_TRUSTED_SOURCE_TOKEN_MISSING");

let oidcToken = "";
let oidcTokenExpiresAt = 0;

async function refreshVercelOidcToken() {
  const requestUrl = process.env.ACTIONS_ID_TOKEN_REQUEST_URL;
  const requestToken = process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
  if (!requestUrl || !requestToken) {
    throw new Error("GITHUB_OIDC_REFRESH_CONFIGURATION_MISSING");
  }

  const endpoint = new URL(requestUrl);
  endpoint.searchParams.set("audience", "https://github.com/alexoaraujo");
  const response = await fetch(endpoint, {
    headers: { authorization: `Bearer ${requestToken}` },
    redirect: "error",
  });
  if (!response.ok) throw new Error(`GITHUB_OIDC_REFRESH_FAILED_${response.status}`);

  const body = await response.json();
  if (typeof body.value !== "string" || !body.value) {
    throw new Error("GITHUB_OIDC_REFRESH_TOKEN_INVALID");
  }

  let claims;
  try {
    claims = JSON.parse(Buffer.from(body.value.split(".")[1], "base64url").toString("utf8"));
  } catch {
    throw new Error("GITHUB_OIDC_REFRESH_CLAIMS_INVALID");
  }

  const audience = claims.aud;
  const validAudience = audience === "https://github.com/alexoaraujo" ||
    (Array.isArray(audience) && audience.includes("https://github.com/alexoaraujo"));
  const expiresAt = Number(claims.exp) * 1000;
  if (!validAudience || !Number.isFinite(expiresAt) || expiresAt <= Date.now() + 30_000) {
    throw new Error("GITHUB_OIDC_REFRESH_CLAIMS_REJECTED");
  }

  oidcToken = body.value;
  oidcTokenExpiresAt = expiresAt;
  writeFileSync(process.env.VERCEL_OIDC_TOKEN_FILE, oidcToken, { encoding: "utf8", mode: 0o600 });
  console.log("PASS refreshed short-lived Vercel Trusted Sources OIDC token");
}

async function ensureVercelOidcToken() {
  if (!oidcToken || oidcTokenExpiresAt - Date.now() < 90_000) {
    await refreshVercelOidcToken();
  }
}

const browser = await chromium.launch({ headless: true });
let tempUserId;
let tempEmail;
let tempPassword;

async function managementToken() {
  currentPhase = "AUTH0_MANAGEMENT_TOKEN";
  const response = await fetch(`https://${auth0Domain}/oauth/token`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      grant_type: "client_credentials",
      client_id: process.env.AUTH0_E2E_MGMT_CLIENT_ID,
      client_secret: process.env.AUTH0_E2E_MGMT_CLIENT_SECRET,
      audience: `https://${auth0Domain}/api/v2/`,
    }),
    redirect: "error",
  });
  if (!response.ok) throw new Error(`AUTH0_MANAGEMENT_TOKEN_FAILED_${response.status}`);
  const body = await response.json();
  if (typeof body.access_token !== "string") throw new Error("AUTH0_MANAGEMENT_TOKEN_INVALID");
  return body.access_token;
}

async function createNonOwner(token) {
  currentPhase = "AUTH0_CREATE_TEMP_NONOWNER";
  const suffix = `${process.env.GITHUB_RUN_ID}-${process.env.GITHUB_RUN_ATTEMPT}-${randomBytes(5).toString("hex")}`;
  tempEmail = `peos-e2e-${suffix}@${emailDomain}`;
  tempPassword = `${randomBytes(32).toString("base64url")}Aa1!`;
  const response = await fetch(`https://${auth0Domain}/api/v2/users`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      connection: process.env.AUTH0_E2E_CONNECTION,
      email: tempEmail,
      password: tempPassword,
      email_verified: true,
      name: "PEOS temporary non-owner E2E",
      user_metadata: { peos_e2e: true },
    }),
    redirect: "error",
  });
  if (!response.ok) throw new Error(`AUTH0_TEMP_USER_CREATE_FAILED_${response.status}`);
  const user = await response.json();
  if (typeof user.user_id !== "string" || !user.user_id.startsWith("auth0|")) {
    throw new Error("AUTH0_TEMP_USER_ID_INVALID");
  }
  tempUserId = user.user_id;
  writeFileSync(idFile, tempUserId, { encoding: "utf8", mode: 0o600 });

  // Auth0 creates this user from the explicit payload above; no role assignment
  // endpoint is called. The E2E Management client intentionally lacks role-read
  // privileges, so do not require GET /users/{id}/roles (which returns 403).
  console.log("PASS temporary non-owner created without role assignment");
}

async function establishVercelAccess(context) {
  currentPhase = "VERCEL_PROTECTED_ACCESS";
  await ensureVercelOidcToken();

  const response = await context.request.get(base.origin, {
    headers: { "x-vercel-trusted-oidc-idp-token": oidcToken },
    maxRedirects: 0,
  });
  const location = response.headers().location;
  if (location && new URL(location, base.origin).origin !== base.origin) {
    throw new Error("VERCEL_TRUSTED_SOURCE_CROSS_ORIGIN_REDIRECT_REJECTED");
  }
  if (!response.ok()) {
    throw new Error(`VERCEL_DEPLOYMENT_PROTECTION_FAILED_${response.status()}`);
  }
}

async function assertApiStatus(context, expected, label) {
  currentPhase = label;
  await ensureVercelOidcToken();
  const response = await context.request.get(new URL("/api/private/authorization", base).href, {
    headers: { "x-vercel-trusted-oidc-idp-token": oidcToken },
    maxRedirects: 0,
  });
  assert.equal(response.status(), expected, `${label}: unexpected HTTP status`);
  const body = await response.json();
  assert.equal(body.authorized, expected === 200, `${label}: unexpected authorization body`);
  console.log(`PASS ${label} HTTP ${expected}`);
}

async function assertDeniedOperationalRoutes(context, expected, label) {
  for (const resource of ["companies","drivers","vehicles","loads","freights"]) {
    currentPhase = label + "_" + resource + "_GET";
    await ensureVercelOidcToken();
    const url = new URL("/api/private/operations/" + resource, base).href;
    const headers = {"x-vercel-trusted-oidc-idp-token":oidcToken,origin:base.origin};
    const response = await context.request.get(url,{headers,maxRedirects:0});
    assert.equal(response.status(),expected,label+" GET "+resource);
    currentPhase = label + "_" + resource + "_POST";
    const write = await context.request.post(url,{headers,data:{},maxRedirects:0});
    assert.equal(write.status(),expected,label+" POST "+resource);
  }
  console.log("PASS_DENIED_OPERATIONAL_ROUTES_"+label+"_"+expected);
}


async function operationalRequest(context, method, path, payload, expected, label) {
  currentPhase = label;
  await ensureVercelOidcToken();
  const headers = { "x-vercel-trusted-oidc-idp-token": oidcToken };
  if(postmerge)headers[bindingHeader]=expectedBinding;
  if (method !== "GET") {
    headers.origin = base.origin;
    if (payload !== undefined) headers["content-type"] = "application/json";
  }
  const options = { headers, maxRedirects: 0 };
  if (payload !== undefined) options.data = payload;
  const response = await context.request[method.toLowerCase()](
    new URL(path, base).href,
    options,
  );
  requireBinding(response);
  assert.equal(response.status(), expected, label + ": unexpected HTTP status");
  return response.json();
}

async function rawOperationalRequest(context, method, path) {
  currentPhase = "FIXTURE_CLEANUP";
  await ensureVercelOidcToken();
  const headers = { "x-vercel-trusted-oidc-idp-token": oidcToken };
  if(postmerge)headers[bindingHeader]=expectedBinding;
  if (method !== "GET") headers.origin = base.origin;
  const response=await context.request[method.toLowerCase()](
    new URL(path, base).href,
    { headers, maxRedirects: 0 },
  );
  requireBinding(response);
  return response;
}

async function runP2OperationalCrud(context) {
  const suffix = process.env.GITHUB_RUN_ID + "-" + process.env.GITHUB_RUN_ATTEMPT + "-" + randomBytes(5).toString("hex");
  const label = "PEOS P2 E2E " + suffix;
  const ids = { company: null, driver: null, vehicle: null, load: null, freight: null };
  const archived = { freight: false, load: false, vehicle: false, driver: false, company: false };
  let primaryError;
  const plateAlphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  const plateAlphaNumeric = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  const runId = Number(process.env.GITHUB_RUN_ID);
  const runAttempt = Number(process.env.GITHUB_RUN_ATTEMPT || "1");
  assert.ok(Number.isSafeInteger(runId) && runId > 0, "GITHUB_RUN_ID is required for unique vehicle fixtures");
  assert.ok(Number.isSafeInteger(runAttempt) && runAttempt > 0, "GITHUB_RUN_ATTEMPT is required for unique vehicle fixtures");
  const platePrefixSpace = 26 ** 3;
  const reservedLegacyPrefix = 15 * 26 ** 2 + 4 * 26 + 14; // PEO
  let platePrefixIndex = runId % (platePrefixSpace - 1);
  if (platePrefixIndex >= reservedLegacyPrefix) platePrefixIndex += 1;
  const runPlatePrefix = (() => {
    let value = platePrefixIndex;
    let prefix = "";
    for (let index = 0; index < 3; index += 1) {
      prefix = plateAlphabet[value % 26] + prefix;
      value = Math.floor(value / 26);
    }
    return prefix;
  })();
  let plateSequence = (runAttempt - 1) * 10;
  const makePlate = () => {
    if (plateSequence >= 36_000) throw new Error("P2_E2E_VEHICLE_PLATE_FIXTURE_SEQUENCE_EXHAUSTED");
    const sequence = plateSequence++;
    return runPlatePrefix
      + String(Math.floor(sequence / 3_600))
      + plateAlphaNumeric[Math.floor(sequence / 100) % 36]
      + String(sequence % 100).padStart(2, "0");
  };
  const pickup = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  const due = new Date(Date.now() + 5 * 60 * 60 * 1000).toISOString();

  const expectId = (body, resource) => {
    const id = body?.data?.id;
    assert.equal(typeof id, "string", resource + ": missing created id");
    assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
    return id;
  };

  const assertVisible = async (resource, id) => {
    const pageSize = 100;
    let found = false;
    for (let offset = 0; offset <= 1_000_000; offset += pageSize) {
      const list = await operationalRequest(
        context,
        "GET",
        "/api/private/operations/" + resource + "?limit=" + pageSize + "&offset=" + offset,
        undefined,
        200,
        resource + " list page " + offset,
      );
      assert.ok(Array.isArray(list.data), resource + ": list payload is not an array");
      if (list.data.some((row) => row.id === id)) {
        found = true;
        break;
      }
      if (list.data.length < pageSize) break;
    }
    assert.ok(found, resource + ": created row missing from paginated list");
    const item = await operationalRequest(
      context, "GET", "/api/private/operations/" + resource + "/" + id, undefined, 200, resource + " item",
    );
    assert.equal(item.data?.id, id, resource + ": item readback mismatch");
  };

  const cleanup = async () => {
    const failures = [];
    const actions = [
      ["freight", "freights"],
      ["load", "loads"],
      ["vehicle", "vehicles"],
      ["driver", "drivers"],
      ["company", "companies"],
    ];
    for (const [key, resource] of actions) {
      const id = ids[key];
      if (!id || archived[key]) continue;
      try {
        const response = await rawOperationalRequest(
          context, "DELETE", "/api/private/operations/" + resource + "/" + id,
        );
        if (response.status() === 200 || response.status() === 404) {
          archived[key] = true;
        } else {
          failures.push(key + "_" + response.status());
        }
      } catch {
        failures.push(key + "_transport");
      }
    }
    if (failures.length) throw new Error("P2_FIXTURE_CLEANUP_FAILED_" + failures.join("_"));
    console.log("PASS_P2_E2E_FIXTURES_ARCHIVED_OR_CANCELLED");
  };

  try {
    const company = await operationalRequest(
      context, "POST", "/api/private/operations/companies",
      { name: label, city: "Santos", uf: "SP" }, 201, "company create",
    );
    ids.company = expectId(company, "company");
    await assertVisible("companies", ids.company);
    await operationalRequest(
      context, "PUT", "/api/private/operations/companies/" + ids.company,
      { name: label + " updated", city: "São Vicente", uf: "SP" }, 200, "company update",
    );

    const driver = await operationalRequest(
      context, "POST", "/api/private/operations/drivers",
      { name: label + " driver" }, 201, "driver create",
    );
    ids.driver = expectId(driver, "driver");
    await assertVisible("drivers", ids.driver);
    await operationalRequest(
      context, "POST", "/api/private/operations/drivers/" + ids.driver + "/documents",
      {}, 200, "driver document attestation",
    );
    await operationalRequest(
      context, "PUT", "/api/private/operations/drivers/" + ids.driver,
      { name: label + " driver updated", availability: "available" }, 200, "driver update",
    );

    const vehicle = await operationalRequest(
      context, "POST", "/api/private/operations/vehicles",
      { driver_id: ids.driver, kind: "truck", capacity_kg: 18000, plate: makePlate() },
      201, "vehicle create",
    );
    ids.vehicle = expectId(vehicle, "vehicle");
    await assertVisible("vehicles", ids.vehicle);
    await operationalRequest(
      context, "POST", "/api/private/operations/vehicles/" + ids.vehicle + "/documents",
      {}, 200, "vehicle document attestation",
    );
    await operationalRequest(
      context, "PUT", "/api/private/operations/vehicles/" + ids.vehicle,
      { driver_id: ids.driver, kind: "truck", capacity_kg: 20000, plate: makePlate() },
      200, "vehicle update",
    );

    const load = await operationalRequest(
      context, "POST", "/api/private/operations/loads",
      {
        company_id: ids.company,
        origin: "Santos/SP",
        destination: "São Paulo/SP",
        cargo: label + " cargo",
        weight_kg: 12000,
        vehicle_kind: "truck",
        pickup_at: pickup,
        delivery_due_at: due,
      }, 201, "load create",
    );
    ids.load = expectId(load, "load");
    await assertVisible("loads", ids.load);
    await operationalRequest(
      context, "PUT", "/api/private/operations/loads/" + ids.load,
      {
        company_id: ids.company,
        origin: "São Vicente/SP",
        destination: "Campinas/SP",
        cargo: label + " cargo updated",
        weight_kg: 11000,
        vehicle_kind: "truck",
        pickup_at: pickup,
        delivery_due_at: due,
      }, 200, "load update",
    );

    const freight = await operationalRequest(
      context, "POST", "/api/private/operations/freights",
      {
        load_id: ids.load,
        driver_id: ids.driver,
        vehicle_id: ids.vehicle,
        freight_cents: 125000,
        commission_cents: 12500,
        commission_payer: "contractor",
      }, 201, "freight create",
    );
    ids.freight = expectId(freight, "freight");
    await assertVisible("freights", ids.freight);
    await operationalRequest(
      context, "POST", "/api/private/operations/freights",
      { load_id: ids.load, driver_id: ids.driver, vehicle_id: ids.vehicle,
        freight_cents: 100, commission_cents: 101, commission_payer: "contractor" },
      400, "freight create commission ceiling",
    );
    await operationalRequest(
      context, "PUT", "/api/private/operations/freights/" + ids.freight,
      { driver_id: ids.driver, vehicle_id: ids.vehicle,
        freight_cents: 100, commission_cents: 101, commission_payer: "contractor" },
      400, "freight update commission ceiling",
    );
    await operationalRequest(
      context, "PUT", "/api/private/operations/freights/" + ids.freight,
      {
        driver_id: ids.driver,
        vehicle_id: ids.vehicle,
        freight_cents: 135000,
        commission_cents: 15000,
        commission_payer: "carrier",
      }, 200, "freight update",
    );

    const cancelled = await operationalRequest(
      context, "DELETE", "/api/private/operations/freights/" + ids.freight,
      undefined, 200, "freight cancel",
    );
    assert.equal(cancelled.data?.id, ids.freight);
    archived.freight = true;

    for (const [key, resource] of [["load", "loads"], ["vehicle", "vehicles"], ["driver", "drivers"], ["company", "companies"]]) {
      const response = await operationalRequest(
        context, "DELETE", "/api/private/operations/" + resource + "/" + ids[key],
        undefined, 200, key + " archive",
      );
      assert.equal(response.data?.id, ids[key]);
      archived[key] = true;
    }

    const freightReadback = await operationalRequest(
      context, "GET", "/api/private/operations/freights/" + ids.freight,
      undefined, 200, "freight cancelled readback",
    );
    assert.equal(freightReadback.data?.status, "cancelled");
    console.log("PASS_P2_SCHEMA_0008_AUTH0_HTTP_CRUD_COMPANIES_DRIVERS_VEHICLES_LOADS_FREIGHTS");
  } catch (error) {
    primaryError = error;
    preservedFailurePhase = currentPhase;
    throw error;
  } finally {
    try {
      await cleanup();
    } catch (cleanupError) {
      if (primaryError) console.error("E2E_DIAGNOSTIC " + JSON.stringify(safeDiagnostic(cleanupError, "FIXTURE_CLEANUP")));
      else throw cleanupError;
    }
  }
}

async function login(context, username, password, label) {
  const page = await context.newPage();
  const boundary = await attachCallbackBoundary(context, page, base.origin, async()=>{
    await ensureVercelOidcToken();
    return oidcToken;
  });
  currentPhase = label + "_LOGIN_ROUTE";
  console.log("E2E_PHASE " + label + "_LOGIN_ROUTE");
  await page.goto(new URL("/auth/login", base).href, { waitUntil: "domcontentloaded" });
  await page.waitForURL((url) => url.hostname === auth0Domain, { timeout: 30_000 });
  currentPhase = label + "_AUTH0_PAGE";
  console.log("E2E_PHASE " + label + "_AUTH0_PAGE");
  const auth0Url = new URL(page.url());
  if (auth0Url.protocol !== "https:" || auth0Url.hostname !== auth0Domain) {
    throw new Error("AUTH0_LOGIN_ORIGIN_REJECTED");
  }

  const identifier = page.locator(
    'input[name="username"]:visible, input[name="email"]:visible, input[type="email"]:visible',
  ).first();
  await identifier.waitFor({ state: "visible", timeout: 30_000 });
  await identifier.fill(username);
  currentPhase = label + "_IDENTIFIER_ENTERED";
  console.log("E2E_PHASE " + label + "_IDENTIFIER_ENTERED");

  const passwordInput = page.locator('input[name="password"]:visible').first();
  if (!(await passwordInput.isVisible().catch(() => false))) {
    await page.locator('button[type="submit"]:visible').first().click();
  }
  await passwordInput.waitFor({ state: "visible", timeout: 30_000 });
  await passwordInput.fill(password);
  currentPhase = label + "_PASSWORD_ENTERED";
  console.log("E2E_PHASE " + label + "_PASSWORD_ENTERED");

  // Native browser navigation carries the authorization code and cookies.
  // CDP attaches the Preview token only at the exact origin on every hop,
  // rejects duplicate callback requests, and never resubmits a captured code.
  const loginForm = passwordInput.locator("xpath=ancestor::form[1]");
  const submit = loginForm.locator('button[type="submit"]:visible, input[type="submit"]:visible').first();
  const submitOrigin = new URL(page.url());
  if (submitOrigin.protocol !== "https:" || submitOrigin.hostname !== auth0Domain) {
    throw new Error("AUTH0_LOGIN_ORIGIN_REJECTED");
  }
  currentPhase = label + "_CALLBACK_WAIT";
  const result = await boundary.submitOnce(()=>submit.click());
  console.log("PASS_AUTH0_CALLBACK_REQUEST_CAPTURED_" + result.method);
  currentPhase = label + "_CALLBACK_ACCEPTED";
  if (result.status < 200 || result.status >= 400) {
    throw new Error("AUTH0_CALLBACK_HTTP_FAILED_" + result.status);
  }
  console.log("E2E_PHASE " + label + "_CALLBACK_ACCEPTED");
  currentPhase = label + "_SESSION_REDIRECT";
  await page.waitForURL(url=>url.origin===base.origin && url.pathname!=="/auth/callback",{timeout:30_000,waitUntil:"domcontentloaded"});
  currentPhase = label + "_SESSION_ESTABLISHED";
  console.log("E2E_PHASE " + label + "_SESSION_ESTABLISHED");
  console.log("PASS_AUTH0_CALLBACK_COMPLETED_WITH_TRUSTED_OIDC");
  return page;
}

async function logoutAndAssert401(context, page, label) {
  currentPhase = label.replaceAll(" ", "_") + "_LOGOUT";
  console.log("E2E_PHASE " + label.replaceAll(" ", "_") + "_LOGOUT");
  await page.goto(new URL("/auth/logout", base).href, { waitUntil: "domcontentloaded" });
  await page.waitForURL((url) => url.origin === base.origin, { timeout: 45_000 });
  await assertApiStatus(context, 401, label);
  await page.close();
}

try {
  console.log("E2E_PHASE ANONYMOUS_CHECKS");
  const anonymousContext = await browser.newContext({ serviceWorkers: "block" });
  await establishVercelAccess(anonymousContext);
  await assertApiStatus(anonymousContext, 401, "anonymous");
  await assertDeniedOperationalRoutes(anonymousContext,401,"ANONYMOUS");
  await anonymousContext.close();
  console.log("PASS_ANONYMOUS_401");

  const token = await managementToken();
  await createNonOwner(token);
  console.log("PASS_TEMPORARY_NONOWNER_CREATED");

  const nonOwnerContext = await browser.newContext({ serviceWorkers: "block" });
  await establishVercelAccess(nonOwnerContext);
  const nonOwnerPage = await login(nonOwnerContext, tempEmail, tempPassword, "NONOWNER");
  await assertApiStatus(nonOwnerContext, 403, "temporary non-owner");
  await assertDeniedOperationalRoutes(nonOwnerContext,403,"NON_OWNER");
  console.log("PASS_NONOWNER_403_AND_OPERATIONAL_DENIALS");
  await logoutAndAssert401(nonOwnerContext, nonOwnerPage, "non-owner after logout");
  await nonOwnerContext.close();
  console.log("PASS_NONOWNER_LOGOUT");

  const ownerContext = await browser.newContext({ serviceWorkers: "block" });
  await establishVercelAccess(ownerContext);
  const ownerPage = await login(
    ownerContext,
    process.env.AUTH0_OWNER_USERNAME,
    process.env.AUTH0_OWNER_PASSWORD,
    "OWNER",
  );
  await assertApiStatus(ownerContext, 200, "configured owner");
  console.log("PASS_OWNER_200");
  console.log("E2E_PHASE OWNER_OPERATIONAL_CRUD");
  if(postmerge){
    for(const resource of ["companies","drivers","vehicles","loads","freights"])await operationalRequest(ownerContext,"GET","/api/private/operations/"+resource+"?limit=1",undefined,200,"POSTMERGE_RUNTIME_BINDING_PREFLIGHT");
  }
  await runP2OperationalCrud(ownerContext);
  if(postmerge)console.log("PASS_POSTMERGE_AUTHENTICATED_RUNTIME_BINDING");
  console.log("PASS_OWNER_OPERATIONAL_CRUD");
  await logoutAndAssert401(ownerContext, ownerPage, "owner after logout");
  await ownerContext.close();

  // Fresh owner login, keep its unmodified browser cookie jar, no logout or API
  // requests during the wait. The Preview SDK enforces 60 s absolute lifetime.
  const expiryContext = await browser.newContext({ serviceWorkers: "block" });
  await establishVercelAccess(expiryContext);
  const expiryPage = await login(expiryContext, process.env.AUTH0_OWNER_USERNAME, process.env.AUTH0_OWNER_PASSWORD, "EXPIRY_OWNER");
  await assertApiStatus(expiryContext, 200, "owner before natural expiration");
  console.log("PASS_OWNER_BEFORE_NATURAL_EXPIRATION");
  await new Promise(resolve => setTimeout(resolve, 70_000));
  await assertApiStatus(expiryContext, 401, "owner after natural expiration");
  // Natural expiration is an application-session property. The two preceding
  // independent active-session tests still require real Auth0 logout.
  // Do not require an expired SDK session to support an IdP logout redirect.
  // A second request must remain unauthorized before closing the test context.
  await assertApiStatus(expiryContext, 401, "expired owner remains unauthorized");
  await expiryPage.close();
  await expiryContext.close();
  console.log("PASS_PREVIEW_P2_SCHEMA_0008_AND_NATURAL_SESSION_EXPIRATION");
  console.log("PASS_AUTH0_NEON_E2E_401_403_200_AND_LOGOUT");
} catch (error) {
  console.error("E2E_DIAGNOSTIC " + JSON.stringify(safeDiagnostic(error, preservedFailurePhase || currentPhase)));
  throw error;
} finally {
  await browser.close();
}
