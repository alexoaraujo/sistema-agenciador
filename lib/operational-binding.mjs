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
  try {
    const u=new URL(env.DATABASE_URL??"");
    if (!["postgres:","postgresql:"].includes(u.protocol)||u.username!=="agenciador_runtime_login"||!u.password
     ||u.hostname!==host||u.port||u.hash||u.pathname!=="/agenciador_db"
     ||u.searchParams.size!==2||u.searchParams.get("sslmode")!=="verify-full"
     ||u.searchParams.get("channel_binding")!=="require") return null;
    return {connection:env.DATABASE_URL};
  } catch {return null;}
}
