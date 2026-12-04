import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { captureCallbackOnce } from "./combined-callback.mjs";

const required = [
  "BASE_URL",
  "AUTH0_DOMAIN",
  "AUTH0_OWNER_USERNAME",
  "AUTH0_OWNER_PASSWORD",
  "AUTH0_E2E_MGMT_CLIENT_ID",
  "AUTH0_E2E_MGMT_CLIENT_SECRET",
  "AUTH0_E2E_CONNECTION",
  "AUTH0_E2E_EMAIL_DOMAIN",
  "AUTH0_E2E_USER_ID_FILE",
  "VERCEL_OIDC_TOKEN_FILE",
  "PLAYWRIGHT_HOME",
  "GITHUB_RUN_ID",
  "GITHUB_RUN_ATTEMPT",
];
for (const key of required) {
  if (!process.env[key]) throw new Error(`E2E_CONFIGURATION_MISSING_${key}`);
}

const require = createRequire(join(process.env.PLAYWRIGHT_HOME, "package.json"));
const { chromium } = require("playwright");
const base = new URL(process.env.BASE_URL);
const auth0Domain = process.env.AUTH0_DOMAIN.toLowerCase();
const emailDomain = process.env.AUTH0_E2E_EMAIL_DOMAIN.toLowerCase();
const idFile = process.env.AUTH0_E2E_USER_ID_FILE;
let currentPhase = "INITIALIZATION";
let preservedFailurePhase = null;

if (base.protocol !== "https:" || base.origin !== "https://sistema-agenciador-git-fix-peos-combined-p2-20261203-aoa4.vercel.app" ||
    base.username || base.password || base.pathname !== "/" || base.search || base.hash) {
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

async function attachTrustedSourceToPage(page) {
  // Page-level interception covers the Auth0 cross-origin redirect back to
  // /auth/callback. Attach the token only to this exact Vercel origin.
  await page.route("**/*", async (route) => {
    const requestUrl = new URL(route.request().url());
    const headers = { ...route.request().headers() };

    if (requestUrl.origin === base.origin) {
      await ensureVercelOidcToken();
      headers["x-vercel-trusted-oidc-idp-token"] = oidcToken;
      console.log(`VERCEL_TRUSTED_SOURCE_HEADER_ATTACHED ${requestUrl.pathname}`);
    } else {
      delete headers["x-vercel-trusted-oidc-idp-token"];
    }

    await route.continue({ headers });
  });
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
  assert.equal(response.status(), expected, label + ": unexpected HTTP status");
  return response.json();
}

async function rawOperationalRequest(context, method, path) {
  currentPhase = "FIXTURE_CLEANUP";
  await ensureVercelOidcToken();
  const headers = { "x-vercel-trusted-oidc-idp-token": oidcToken };
  if (method !== "GET") headers.origin = base.origin;
  return context.request[method.toLowerCase()](
    new URL(path, base).href,
    { headers, maxRedirects: 0 },
  );
}

async function runP2OperationalCrud(context) {
  const suffix = process.env.GITHUB_RUN_ID + "-" + process.env.GITHUB_RUN_ATTEMPT + "-" + randomBytes(5).toString("hex");
  const label = "PEOS P2 E2E " + suffix;
  const ids = { company: null, driver: null, vehicle: null, load: null, freight: null };
  const archived = { freight: false, load: false, vehicle: false, driver: false, company: false };
  let primaryError;
  const makePlate = () => {
    const bytes = randomBytes(2);
    const letter = "ABCDEFGHJKLMNPQRSTUVWXYZ"[bytes[1] % 24];
    return "PEO" + (bytes[0] % 10) + letter + String(bytes[0] % 100).padStart(2, "0");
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
    const list = await operationalRequest(
      context, "GET", "/api/private/operations/" + resource, undefined, 200, resource + " list",
    );
    assert.ok(Array.isArray(list.data), resource + ": list payload is not an array");
    assert.ok(list.data.some((row) => row.id === id), resource + ": created row missing from list");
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
    console.log("PASS_P2_SCHEMA_0007_AUTH0_HTTP_CRUD_COMPANIES_DRIVERS_VEHICLES_LOADS_FREIGHTS");
  } catch (error) {
    primaryError = error;
    preservedFailurePhase = currentPhase;
    throw error;
  } finally {
    try {
      await cleanup();
    } catch (cleanupError) {
      if (primaryError) console.error("P2_FIXTURE_CLEANUP_FAILED", cleanupError.message);
      else throw cleanupError;
    }
  }
}

async function login(context, username, password, label) {
  const page = await context.newPage();
  await attachTrustedSourceToPage(page);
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

  // Intercept the browser callback before it reaches the server. The only
  // network submission is the context.request call below, using the shared cookies.
  currentPhase = label + "_CALLBACK_WAIT";
  const callbackRequest = await captureCallbackOnce(page, base.origin, () =>
    page.locator('button[type="submit"]:visible').first().click(),
  );

  console.log(`PASS_AUTH0_CALLBACK_REQUEST_CAPTURED_${callbackRequest.method}`);
  currentPhase = label + "_CALLBACK_CAPTURED";
  console.log("E2E_PHASE " + label + "_CALLBACK_CAPTURED");

  await ensureVercelOidcToken();
  const callbackHeaders = {
    "x-vercel-trusted-oidc-idp-token": oidcToken,
  };
  if (callbackRequest.contentType) {
    callbackHeaders["content-type"] = callbackRequest.contentType;
  }

  currentPhase = label + "_CALLBACK_SUBMIT";
  let callbackResponse;
  if (callbackRequest.method === "GET") {
    callbackResponse = await context.request.get(callbackRequest.url, {
      headers: callbackHeaders,
      maxRedirects: 0,
    });
  } else if (callbackRequest.method === "POST" && typeof callbackRequest.postData === "string") {
    callbackResponse = await context.request.post(callbackRequest.url, {
      headers: callbackHeaders,
      data: callbackRequest.postData,
      maxRedirects: 0,
    });
  } else {
    throw new Error("AUTH0_CALLBACK_METHOD_OR_BODY_REJECTED");
  }
  if (callbackResponse.status() >= 400) {
    throw new Error(`AUTH0_CALLBACK_HTTP_FAILED_${callbackResponse.status()}`);
  }
  currentPhase = label + "_CALLBACK_ACCEPTED";
  console.log("E2E_PHASE " + label + "_CALLBACK_ACCEPTED");

  const callbackLocation = callbackResponse.headers().location;
  const destination = callbackLocation
    ? new URL(callbackLocation, base.origin)
    : new URL("/", base.origin);
  if (destination.origin !== base.origin || destination.pathname === "/auth/callback") {
    throw new Error("AUTH0_CALLBACK_DESTINATION_REJECTED");
  }

  currentPhase = label + "_SESSION_REDIRECT";
  await page.goto(destination.href, { waitUntil: "domcontentloaded" });
  await page.waitForURL((url) => url.origin === base.origin, { timeout: 30_000 });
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
  await runP2OperationalCrud(ownerContext);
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
  console.log("PASS_PREVIEW_P2_SCHEMA_0007_AND_NATURAL_SESSION_EXPIRATION");
  console.log("PASS_AUTH0_NEON_E2E_401_403_200_AND_LOGOUT");
} catch (error) {
  const name = typeof error?.name === "string" && /^[A-Za-z][A-Za-z0-9_]{0,31}$/.test(error.name)
    ? error.name : "Error";
  const message = typeof error?.message === "string" ? error.message : "";
  let code = /^[A-Z0-9_:-]{1,120}$/.test(message) ? message : "UNCLASSIFIED_FAILURE";
  if (error?.name === "TimeoutError") code = "PLAYWRIGHT_TIMEOUT";
  else if (error?.code === "ERR_ASSERTION") code = "ASSERTION_FAILED";
  const phaseSource = preservedFailurePhase || currentPhase;
  const phase = typeof phaseSource === "string"
    ? phaseSource.replace(/[^A-Za-z0-9_:-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 100) || "UNKNOWN_PHASE"
    : "UNKNOWN_PHASE";
  const diagnostic = {name, code, phase};
  if (Number.isInteger(error?.actual)) diagnostic.actual = error.actual;
  if (Number.isInteger(error?.expected)) diagnostic.expected = error.expected;
  console.error("E2E_DIAGNOSTIC " + JSON.stringify(diagnostic));
  throw error;
} finally {
  await browser.close();
}
