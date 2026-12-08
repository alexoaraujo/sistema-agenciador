import { runtimeDatabaseBinding } from "./database-binding.mjs";
const NEON_PROJECT="steep-fog-20143280";
const NEON_BRANCH="br-rapid-poetry-b6elpw4l";
const NEON_ENDPOINT="ep-bitter-cherry-b659o58n";
const NEON_HOST="ep-bitter-cherry-b659o58n.c-2.sa-east-1.aws.neon.tech";
export function operationalBinding(env,now=Date.now()){
 if(env.VERCEL_ENV!=="preview"||env.AGENCY_OPERATIONAL_API_ENABLED!=="true")return null;
 const project=env.AGENCY_OPERATIONAL_NEON_PROJECT_ID,branch=env.AGENCY_OPERATIONAL_BRANCH_ID,endpoint=env.AGENCY_OPERATIONAL_ENDPOINT_ID;
 const sha=env.AGENCY_OPERATIONAL_APPROVED_SHA,expiry=env.AGENCY_OPERATIONAL_LEASE_EXPIRES_AT;
 if(project!==NEON_PROJECT||branch!==NEON_BRANCH||endpoint!==NEON_ENDPOINT||env.AGENCY_OPERATIONAL_DB_HOST!==NEON_HOST||env.AGENCY_DB_HOST!==NEON_HOST||!/^[0-9a-f]{40}$/.test(sha??"")||sha!==env.VERCEL_GIT_COMMIT_SHA||!/^\\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\d:\\d\\dZ$/.test(expiry??""))return null;
 const until=Date.parse(expiry);
 if(!Number.isFinite(now)||!Number.isFinite(until)||new Date(until).toISOString()!==expiry.replace("Z",".000Z")||until-now<=0||until-now>86400000)return null;
 const database=runtimeDatabaseBinding(env);
 if(!database||database.host!==NEON_HOST)return null;
 return {connection:database.connection};
}
