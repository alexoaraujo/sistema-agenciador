import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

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

if (base.protocol !== "https:" || !base.hostname.endsWith(".vercel.app") ||
    base.username || base.password || base.pathname !== "/" || base.search || base.hash) {
  throw new Error("VERIFIED_PREVIEW_URL_REJECTED");
}
if (!/^[a-z0-9][a-z0-9.-]*\.auth0\.com$/.test(auth0Domain)) {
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

async function assertDisabledOperationalRoutes(context, expected, label) {
  for (const resource of ["companies","drivers","vehicles","loads","freights"]) {
    await ensureVercelOidcToken();
    const url = new URL("/api/private/operations/" + resource, base).href;
    const headers = {"x-vercel-trusted-oidc-idp-token":oidcToken,origin:base.origin};
    const response = await context.request.get(url,{headers,maxRedirects:0});
    assert.equal(response.status(),expected,label+" GET "+resource);
    const write = await context.request.post(url,{headers,data:{},maxRedirects:0});
    assert.equal(write.status(),expected,label+" POST "+resource);
  }
  console.log("PASS_DISABLED_OPERATIONAL_ROUTES_"+label+"_"+expected);
}

async function login(context, username, password) {
  const page = await context.newPage();
  await attachTrustedSourceToPage(page);
  await page.goto(new URL("/auth/login", base).href, { waitUntil: "domcontentloaded" });
  await page.waitForURL((url) => url.hostname === auth0Domain, { timeout: 30_000 });
  const auth0Url = new URL(page.url());
  if (auth0Url.protocol !== "https:" || auth0Url.hostname !== auth0Domain) {
    throw new Error("AUTH0_LOGIN_ORIGIN_REJECTED");
  }

  const identifier = page.locator(
    'input[name="username"]:visible, input[name="email"]:visible, input[type="email"]:visible',
  ).first();
  await identifier.waitFor({ state: "visible", timeout: 30_000 });
  await identifier.fill(username);

  const passwordInput = page.locator('input[name="password"]:visible').first();
  if (!(await passwordInput.isVisible().catch(() => false))) {
    await page.locator('button[type="submit"]:visible').first().click();
  }
  await passwordInput.waitFor({ state: "visible", timeout: 30_000 });
  await passwordInput.fill(password);

  // Capture Auth0's authorization redirect before the browser follows it into
  // Vercel Deployment Protection. Complete the callback through the context's
  // shared cookie jar with the Trusted Sources OIDC header.
  let resolveCallback;
  const callbackReady = new Promise((resolve) => { resolveCallback = resolve; });
  page.on("request", (request) => {
    try {
      const target = new URL(request.url());
      if (target.origin === base.origin && target.pathname === "/auth/callback") {
        resolveCallback({
          url: request.url(),
          method: request.method(),
          contentType: request.headers()["content-type"] || "",
          postData: request.postData(),
        });
      }
    } catch {
      // Ignore unrelated browser requests.
    }
  });

  await page.locator('button[type="submit"]:visible').first().click();
  let callbackTimer;
  const callbackTimeout = new Promise((_, reject) => {
    callbackTimer = setTimeout(
      () => reject(new Error("AUTH0_CALLBACK_REQUEST_NOT_OBSERVED")),
      60_000,
    );
  });
  const callbackRequest = await Promise.race([callbackReady, callbackTimeout])
    .finally(() => clearTimeout(callbackTimer));


  console.log(`PASS_AUTH0_CALLBACK_REQUEST_CAPTURED_${callbackRequest.method}`);

  await ensureVercelOidcToken();
  const callbackHeaders = {
    "x-vercel-trusted-oidc-idp-token": oidcToken,
  };
  if (callbackRequest.contentType) {
    callbackHeaders["content-type"] = callbackRequest.contentType;
  }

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

  const callbackLocation = callbackResponse.headers().location;
  const destination = callbackLocation
    ? new URL(callbackLocation, base.origin)
    : new URL("/", base.origin);
  if (destination.origin !== base.origin || destination.pathname === "/auth/callback") {
    throw new Error("AUTH0_CALLBACK_DESTINATION_REJECTED");
  }

  await page.goto(destination.href, { waitUntil: "domcontentloaded" });
  await page.waitForURL((url) => url.origin === base.origin, { timeout: 30_000 });
  console.log("PASS_AUTH0_CALLBACK_COMPLETED_WITH_TRUSTED_OIDC");
  return page;
}

async function logoutAndAssert401(context, page, label) {
  await page.goto(new URL("/auth/logout", base).href, { waitUntil: "domcontentloaded" });
  await page.waitForURL((url) => url.origin === base.origin, { timeout: 45_000 });
  await assertApiStatus(context, 401, label);
  await page.close();
}

try {
  const anonymousContext = await browser.newContext({ serviceWorkers: "block" });
  await establishVercelAccess(anonymousContext);
  await assertApiStatus(anonymousContext, 401, "anonymous");
  await assertDisabledOperationalRoutes(anonymousContext,401,"ANONYMOUS");
  await anonymousContext.close();

  const token = await managementToken();
  await createNonOwner(token);

  const nonOwnerContext = await browser.newContext({ serviceWorkers: "block" });
  await establishVercelAccess(nonOwnerContext);
  const nonOwnerPage = await login(nonOwnerContext, tempEmail, tempPassword);
  await assertApiStatus(nonOwnerContext, 403, "temporary non-owner");
  await assertDisabledOperationalRoutes(nonOwnerContext,403,"NON_OWNER");
  await logoutAndAssert401(nonOwnerContext, nonOwnerPage, "non-owner after logout");
  await nonOwnerContext.close();

  const ownerContext = await browser.newContext({ serviceWorkers: "block" });
  await establishVercelAccess(ownerContext);
  const ownerPage = await login(
    ownerContext,
    process.env.AUTH0_OWNER_USERNAME,
    process.env.AUTH0_OWNER_PASSWORD,
  );
  await assertApiStatus(ownerContext, 200, "configured owner");
  await assertDisabledOperationalRoutes(ownerContext,503,"OWNER_DISABLED");
  await logoutAndAssert401(ownerContext, ownerPage, "owner after logout");
  await ownerContext.close();

  // Fresh owner login, keep its unmodified browser cookie jar, no logout or API
  // requests during the wait. The Preview SDK enforces 60 s absolute lifetime.
  const expiryContext = await browser.newContext({ serviceWorkers: "block" });
  await establishVercelAccess(expiryContext);
  const expiryPage = await login(expiryContext, process.env.AUTH0_OWNER_USERNAME, process.env.AUTH0_OWNER_PASSWORD);
  await assertApiStatus(expiryContext, 200, "owner before natural expiration");
  await new Promise(resolve => setTimeout(resolve, 70_000));
  await assertApiStatus(expiryContext, 401, "owner after natural expiration");
  // Natural expiration is an application-session property. The two preceding
  // independent active-session tests still require real Auth0 logout.
  // Do not require an expired SDK session to support an IdP logout redirect.
  // A second request must remain unauthorized before closing the test context.
  await assertApiStatus(expiryContext, 401, "expired owner remains unauthorized");
  await expiryPage.close();
  await expiryContext.close();
  console.log("PASS_PREVIEW_SCHEMA_0005_AND_NATURAL_SESSION_EXPIRATION");
  console.log("PASS_AUTH0_NEON_E2E_401_403_200_AND_LOGOUT");
} finally {
  await browser.close();
}
