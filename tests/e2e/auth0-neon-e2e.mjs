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
const oidcToken = readFileSync(process.env.VERCEL_OIDC_TOKEN_FILE, "utf8").trim();
if (!oidcToken) throw new Error("VERCEL_TRUSTED_SOURCE_TOKEN_MISSING");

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

  const rolesResponse = await fetch(
    `https://${auth0Domain}/api/v2/users/${encodeURIComponent(tempUserId)}/roles?per_page=100`,
    { headers: { authorization: `Bearer ${token}` }, redirect: "error" },
  );
  if (!rolesResponse.ok) throw new Error(`AUTH0_TEMP_USER_ROLE_READ_FAILED_${rolesResponse.status}`);
  const roles = await rolesResponse.json();
  if (!Array.isArray(roles) || roles.length !== 0) {
    throw new Error("AUTH0_TEMP_USER_MUST_HAVE_ZERO_ROLES");
  }
}

async function establishVercelAccess(context) {
  // Trusted Sources authenticates each request with the short-lived OIDC header.
  // It does not promise to mint the legacy _vercel_jwt bypass cookie.
  // Scope the header strictly to this deployment origin; never send it to Auth0.
  await context.route("**/*", async (route) => {
    const requestUrl = new URL(route.request().url());
    if (requestUrl.origin !== base.origin) {
      await route.continue();
      return;
    }
    await route.continue({
      headers: {
        ...route.request().headers(),
        "x-vercel-trusted-oidc-idp-token": oidcToken,
      },
    });
  });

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
  const response = await context.request.get(new URL("/api/private/authorization", base).href, {
    headers: { "x-vercel-trusted-oidc-idp-token": oidcToken },
    maxRedirects: 0,
  });
  assert.equal(response.status(), expected, `${label}: unexpected HTTP status`);
  const body = await response.json();
  assert.equal(body.authorized, expected === 200, `${label}: unexpected authorization body`);
  console.log(`PASS ${label} HTTP ${expected}`);
}

async function login(context, username, password) {
  const page = await context.newPage();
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
  await page.locator('button[type="submit"]:visible').first().click();
  await page.waitForURL((url) => url.origin === base.origin, { timeout: 60_000 });
  return page;
}

async function logoutAndAssert401(context, page, label) {
  await page.goto(new URL("/auth/logout", base).href, { waitUntil: "domcontentloaded" });
  await page.waitForURL((url) => url.origin === base.origin, { timeout: 45_000 });
  await assertApiStatus(context, 401, label);
  await page.close();
}

try {
  const anonymousContext = await browser.newContext();
  await establishVercelAccess(anonymousContext);
  await assertApiStatus(anonymousContext, 401, "anonymous");
  await anonymousContext.close();

  const token = await managementToken();
  await createNonOwner(token);

  const nonOwnerContext = await browser.newContext();
  await establishVercelAccess(nonOwnerContext);
  const nonOwnerPage = await login(nonOwnerContext, tempEmail, tempPassword);
  await assertApiStatus(nonOwnerContext, 403, "temporary non-owner");
  await logoutAndAssert401(nonOwnerContext, nonOwnerPage, "non-owner after logout");
  await nonOwnerContext.close();

  const ownerContext = await browser.newContext();
  await establishVercelAccess(ownerContext);
  const ownerPage = await login(
    ownerContext,
    process.env.AUTH0_OWNER_USERNAME,
    process.env.AUTH0_OWNER_PASSWORD,
  );
  await assertApiStatus(ownerContext, 200, "configured owner");
  await logoutAndAssert401(ownerContext, ownerPage, "owner after logout");
  await ownerContext.close();

  console.log("PASS_AUTH0_NEON_E2E_401_403_200_AND_LOGOUT");
} finally {
  await browser.close();
}
