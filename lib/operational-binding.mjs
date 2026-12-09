import { runtimeDatabaseBinding } from "./database-binding.mjs";

// Fail closed: a Preview flag is not sufficient to activate operational APIs.
export function operationalBinding(env, now=Date.now()) {
  if (env.VERCEL_ENV!=="preview" || env.AGENCY_OPERATIONAL_API_ENABLED!=="true") return null;
  const branch=env.AGENCY_OPERATIONAL_BRANCH_ID, endpoint=env.AGENCY_OPERATIONAL_ENDPOINT_ID;
  const sha=env.AGENCY_OPERATIONAL_APPROVED_SHA, expiry=env.AGENCY_OPERATIONAL_LEASE_EXPIRES_AT;
  if (!/^br-[a-z0-9-]{8,60}$/.test(branch??"") || branch==="br-muddy-sound-b6kuslay"
   || !/^ep-[a-z0-9-]{8,60}$/.test(endpoint??"") || endpoint==="ep-fragrant-poetry-b69sk7pk"
   || !/^[0-9a-f]{40}$/.test(sha??"") || sha!==env.VERCEL_GIT_COMMIT_SHA
   || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(expiry??"")) return null;
  const until=Date.parse(expiry);
  if (!Number.isFinite(now)||!Number.isFinite(until)||new Date(until).toISOString()!==expiry.replace("Z",".000Z")
    || until-now<=0 || until-now>86400000) return null;
  const host=endpoint+".c-2.sa-east-1.aws.neon.tech";
  if (env.AGENCY_OPERATIONAL_DB_HOST!==host || env.AGENCY_DB_HOST!==host) return null;
  const database=runtimeDatabaseBinding(env,now);
  if (!database || database.host!==host) return null;
  return {connection:database.connection};
}
