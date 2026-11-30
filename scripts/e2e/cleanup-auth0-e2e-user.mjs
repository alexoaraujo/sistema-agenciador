import { existsSync, readFileSync, rmSync } from "node:fs";

const idFile = process.env.AUTH0_E2E_USER_ID_FILE;
if (!idFile || !existsSync(idFile)) {
  console.log("PASS_AUTH0_TEMP_USER_CLEANUP_NOT_REQUIRED");
  process.exit(0);
}

const domain = process.env.AUTH0_DOMAIN;
const clientId = process.env.AUTH0_E2E_MGMT_CLIENT_ID;
const clientSecret = process.env.AUTH0_E2E_MGMT_CLIENT_SECRET;
if (!domain || !clientId || !clientSecret) {
  throw new Error("AUTH0_CLEANUP_CONFIGURATION_MISSING");
}
const userId = readFileSync(idFile, "utf8").trim();
if (!userId.startsWith("auth0|")) throw new Error("AUTH0_TEMP_USER_ID_REJECTED");

const tokenResponse = await fetch(`https://${domain}/oauth/token`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    grant_type: "client_credentials",
    client_id: clientId,
    client_secret: clientSecret,
    audience: `https://${domain}/api/v2/`,
  }),
  redirect: "error",
});
if (!tokenResponse.ok) throw new Error(`AUTH0_CLEANUP_TOKEN_FAILED_${tokenResponse.status}`);
const tokenBody = await tokenResponse.json();
if (typeof tokenBody.access_token !== "string") throw new Error("AUTH0_CLEANUP_TOKEN_INVALID");
const headers = { authorization: `Bearer ${tokenBody.access_token}` };
const userPath = `https://${domain}/api/v2/users/${encodeURIComponent(userId)}`;

for (const resource of ["sessions", "refresh-tokens"]) {
  const response = await fetch(`${userPath}/${resource}`, {
    method: "DELETE",
    headers,
    redirect: "error",
  });
  if (!response.ok && response.status !== 404) {
    throw new Error(`AUTH0_TEMP_USER_${resource.toUpperCase()}_REVOCATION_FAILED_${response.status}`);
  }
}

const deletion = await fetch(userPath, { method: "DELETE", headers, redirect: "error" });
if (!deletion.ok && deletion.status !== 404) {
  throw new Error(`AUTH0_TEMP_USER_DELETE_FAILED_${deletion.status}`);
}
const readback = await fetch(userPath, { headers, redirect: "error" });
if (readback.status !== 404) {
  throw new Error(`AUTH0_TEMP_USER_DELETE_READBACK_FAILED_${readback.status}`);
}
rmSync(idFile, { force: true });
console.log("PASS_AUTH0_TEMP_USER_SESSIONS_REVOKED_AND_USER_DELETED");
