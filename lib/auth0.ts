import { Auth0Client } from "@auth0/nextjs-auth0/server";
import { branch, dedicatedOrigin } from "./postmerge-runtime-binding.mjs";

export function authConfig() {
  if (process.env.VERCEL_ENV === "production") return null; // Production HOLD until reviewed release gate.
  const { AUTH0_DOMAIN: domain, AUTH0_CLIENT_ID: clientId, AUTH0_CLIENT_SECRET: clientSecret, AUTH0_SECRET: secret, APP_BASE_URL: configuredBaseUrl, AUTH0_ISSUER: issuer, AGENCY_OWNER_SUB: subject } = process.env;
  const appBaseUrl = process.env.VERCEL_GIT_COMMIT_REF===branch ? dedicatedOrigin(process.env) : configuredBaseUrl;
  if (!domain || !clientId || !clientSecret || !secret || !appBaseUrl || !issuer || !subject) return null;
  if (!/^[a-z0-9][a-z0-9.-]*\.auth0\.com$/.test(domain) || issuer !== `https://${domain}/` || !/^[0-9a-f]{64}$/i.test(secret) || subject.trim() !== subject) return null;
  try {
    const url = new URL(appBaseUrl);
    if (url.origin !== appBaseUrl || url.username || url.password || (url.protocol !== "https:" && !(url.protocol === "http:" && url.hostname === "localhost" && !process.env.VERCEL))) return null;
  } catch { return null; }
  return {domain, clientId, clientSecret, secret, appBaseUrl, issuer, subject};
}

export function authClient(config: NonNullable<ReturnType<typeof authConfig>>) {
  // Short absolute lifetime in isolated Vercel Preview for real expiration tests.
  // Production remains disabled by authConfig; local development keeps the normal policy.
  const preview = process.env.VERCEL_ENV === "preview";
  return new Auth0Client({domain: config.domain, clientId: config.clientId, clientSecret: config.clientSecret, secret: config.secret, appBaseUrl: config.appBaseUrl, enableAccessTokenEndpoint: false, authorizationParameters: {scope: "openid profile"}, session: {rolling: true, inactivityDuration: preview ? 60 : 1800, absoluteDuration: preview ? 60 : 28800}});
}
