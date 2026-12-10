// Shared, fail-closed PostgreSQL runtime connection contract.
// Permanent profile is opt-in and bound to the exact isolated Preview.
// Development remains non-operational; no automatic fallback to legacy.
const permanent=Object.freeze({
 project:"prj_I7D83LpNZQRk3i2ljbeiCFNqTCkx",
 branch:"br-quiet-feather-b6j6fdvc",
 endpoint:"ep-old-recipe-b6ejcurh",
 host:"ep-old-recipe-b6ejcurh.c-2.sa-east-1.aws.neon.tech"
});
// No permanent project endpoint (including the baseline) may fall back to legacy.
const permanentHosts=new Set([permanent.host,"ep-plain-mountain-b6yk11kh.c-2.sa-east-1.aws.neon.tech","ep-falling-term-b6mcknf5.c-2.sa-east-1.aws.neon.tech"]);
const timestamp=x=>{
 if(typeof x!=="string"||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(x))return NaN;
 const t=Date.parse(x);
 return Number.isFinite(t)&&new Date(t).toISOString()===x.replace("Z",".000Z")?t:NaN;
};
export function permanentPreviewAuthorized(env,now=Date.now()){
 if(!env||env.AGENCY_RUNTIME_PROFILE!=="permanent-preview"||
 env.VERCEL_ENV!=="preview"||env.VERCEL_GIT_COMMIT_REF!=="preview"||
 env.VERCEL_PROJECT_ID!==permanent.project||
 env.AGENCY_OPERATIONAL_API_ENABLED!=="true"||
 env.AGENCY_OPERATIONAL_BRANCH_ID!==permanent.branch||
 env.AGENCY_OPERATIONAL_ENDPOINT_ID!==permanent.endpoint||
 env.AGENCY_DB_HOST!==permanent.host||env.AGENCY_OPERATIONAL_DB_HOST!==permanent.host||
 !/^[a-f0-9]{40}$/.test(env.AGENCY_OPERATIONAL_APPROVED_SHA??"")||
 env.AGENCY_OPERATIONAL_APPROVED_SHA!==env.VERCEL_GIT_COMMIT_SHA)return false;
 const start=timestamp(env.AGENCY_OPERATIONAL_AUTHORIZATION_ISSUED_AT);
 const end=timestamp(env.AGENCY_OPERATIONAL_LEASE_EXPIRES_AT);
 return Number.isFinite(now)&&Number.isFinite(start)&&Number.isFinite(end)&&
 start<=now&&end>now&&end-start<=3600000;
}

export function runtimeDatabaseBinding(env, now=Date.now()) {
  if (!env || typeof env !== "object") return null;

  const profile=env.AGENCY_RUNTIME_PROFILE;
  const isPermanent=profile==="permanent-preview";
  if(isPermanent){
    if(!permanentPreviewAuthorized(env,now))return null;
  }else{
    if(profile!==undefined&&profile!=="legacy-disposable")return null;
    if(permanentHosts.has(env.AGENCY_DB_HOST)||
      ["preview","development"].includes(env.VERCEL_GIT_COMMIT_REF))return null;
  }
  const connection = env.DATABASE_URL;
  const expectedHost = env.AGENCY_DB_HOST;
  if (
    typeof connection !== "string" ||
    !connection ||
    typeof expectedHost !== "string" ||
    !expectedHost ||
    expectedHost.trim() !== expectedHost
  ) return null;

  try {
    // URL normaliza porta vazia e fragmento vazio. O Probe permanente
    // exige a autoridade literal sem porta e proíbe qualquer fragmento.
    if (isPermanent) {
      const authority = connection.split("://", 2)[1]?.split("/", 1)[0];
      if (!authority?.endsWith("@" + permanent.host) || connection.includes("#")) return null;
    }
    const url = new URL(connection);
    const query = url.searchParams;
    if (
      !["postgres:", "postgresql:"].includes(url.protocol) ||
      url.username !== "agenciador_runtime_login" ||
      !url.password ||
      /[\u0000-\u001f\u007f]/.test(decodeURIComponent(url.password)) ||
      url.hostname !== expectedHost ||
      !url.hostname.endsWith(".neon.tech") ||
      url.hostname.includes("-pooler.") ||
      url.port ||
      url.hash ||
      url.pathname !== (isPermanent ? "/agenciador" : "/agenciador_db") ||
      query.size !== 2 ||
      query.getAll("sslmode").length !== 1 ||
      query.get("sslmode") !== "verify-full" ||
      query.getAll("channel_binding").length !== 1 ||
      query.get("channel_binding") !== "require"
    ) return null;

    return {connection, host: url.hostname};
  } catch {
    return null;
  }
}
