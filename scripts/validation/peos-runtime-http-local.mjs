// Run in a separate process after npm run build. Synthetic credentials only.
// The adapter receives a simulated HTTPS origin. Transport stays on loopback.
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { NodeNextRequest } from "next/dist/server/base-http/node.js";
import { addRequestMeta } from "next/dist/server/request-meta.js";
import { NextRequestAdapter } from "next/dist/server/web/spec-extension/adapters/next-request.js";
import { e2eScope, expectedE2EBindings } from "../e2e/permanent-e2e-contract.mjs";
import { readRuntimeAttestation } from "../e2e/permanent-e2e-runtime-readback.mjs";

const origin = "synthetic.vercel.app";
const path = "/api/peos/runtime-attestation";
const key = randomBytes(32).toString("hex");
const client = "synthetic-client";
const identity = {
  candidate: "a".repeat(40), deployment: "dpl_synthetic",
  auth0ClientIdSha256: createHash("sha256").update(client).digest("hex"),
};
const now = Date.now();
const stamp = offset => new Date(now + offset).toISOString().replace(/\.\d{3}Z$/, "Z");
const authorization = {issuedAt: stamp(-60000), expiresAt: stamp(1800000)};
const bindings = expectedE2EBindings(identity, authorization);
Object.assign(process.env, bindings, {
  VERCEL: "1", VERCEL_ENV: "preview", VERCEL_PROJECT_ID: e2eScope.project,
  VERCEL_DEPLOYMENT_ID: identity.deployment, VERCEL_URL: origin,
  VERCEL_GIT_COMMIT_SHA: identity.candidate, VERCEL_GIT_COMMIT_REF: "preview",
  VERCEL_GIT_REPO_OWNER: "alexoaraujo", VERCEL_GIT_REPO_SLUG: "sistema-agenciador",
  PEOS_RUNTIME_ATTESTATION_KEY: key, AUTH0_DOMAIN: "synthetic.auth0.com",
  AUTH0_ISSUER: "https://synthetic.auth0.com/", AUTH0_CLIENT_ID: client,
  AUTH0_CLIENT_SECRET: "synthetic", AUTH0_SECRET: randomBytes(32).toString("hex"),
  AGENCY_OWNER_SUB: "synthetic|owner",
  DATABASE_URL: "postgresql://agenciador_runtime_login:synthetic@" + bindings.AGENCY_DB_HOST +
    "/agenciador?sslmode=verify-full&channel_binding=require",
});
const {routeModule} = (await import("../../.next/server/app/api/peos/runtime-attestation/route.js")).default;
const server = createServer(async (incoming, outgoing) => {
  try {
    assert.equal(incoming.url, path);
    const node = new NodeNextRequest(incoming);
    addRequestMeta(node, "initURL", "https://" + origin + path);
    const request = NextRequestAdapter.fromNodeNextRequest(node, new AbortController().signal);
    const result = await routeModule.userland.POST(request);
    outgoing.writeHead(result.status, Object.fromEntries(result.headers)).end(await result.text());
  } catch {
    outgoing.writeHead(500).end();
  }
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
try {
  const local = "http://127.0.0.1:" + server.address().port + path;
  for (const [label, mode, body, secret, expected] of [
    ["valid", "preview", undefined, key, 200],
    ["bytes", "preview", "x", key, 404],
    ["wrong key", "preview", undefined, "0".repeat(64), 404],
    ["production guard", "production", undefined, key, 404],
    ["recovery", "preview", undefined, key, 200],
  ]) {
    process.env.VERCEL_ENV = mode;
    let status, cache, error;
    const fetcher = async (url, options) => {
      assert.equal(url, "https://" + origin + path);
      const response = await fetch(local, {...options, body});
      status = response.status;
      cache = response.headers.get("cache-control");
      if (status === 404) error = await response.clone().json();
      return response;
    };
    const proof = readRuntimeAttestation({PEOS_RUNTIME_ATTESTATION_KEY: secret},
      identity, origin, authorization, {fetcher});
    if (expected === 200) assert.equal((await proof).operationalAdmission, "NOT_ATTESTED");
    else {
      await assert.rejects(proof, /HOLD_E2E_RUNTIME_ATTESTATION/);
      assert.deepEqual(error, {error:"not_found"});
    }
    assert.equal(status, expected);
    assert.match(cache, /no-store/);
    console.log(label, status);
  }
} finally {
  server.close();
  server.closeAllConnections();
}
