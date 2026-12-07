import test from "node:test";
import assert from "node:assert/strict";
import {bindingDigest,runtimeBindingDigest,verifyRequestBinding,project,branch} from "../lib/postmerge-runtime-binding.mjs";
const now=Date.parse("2026-12-07T11:00:00Z"),sha="a".repeat(40),endpoint="ep-synthetic-123",host=endpoint+".c-2.sa-east-1.aws.neon.tech",lease="2026-12-07T12:00:00Z";
const profile={deployment:"dpl_Test",sha,neonBranch:"br-synthetic-123",endpoint,host,lease};
const env={VERCEL_PROJECT_ID:project,VERCEL_GIT_COMMIT_REF:branch,VERCEL_DEPLOYMENT_ID:profile.deployment,VERCEL_GIT_COMMIT_SHA:sha,VERCEL_ENV:"preview",AGENCY_OPERATIONAL_API_ENABLED:"true",AGENCY_OPERATIONAL_BRANCH_ID:profile.neonBranch,AGENCY_OPERATIONAL_ENDPOINT_ID:endpoint,AGENCY_OPERATIONAL_APPROVED_SHA:sha,AGENCY_OPERATIONAL_LEASE_EXPIRES_AT:lease,AGENCY_OPERATIONAL_DB_HOST:host,AGENCY_DB_HOST:host,DATABASE_URL:"postgresql://agenciador_runtime_login:synthetic@"+host+"/agenciador_db?sslmode=verify-full&channel_binding=require"};
test("runtime and protected expected binding agree without including credentials",()=>{
 const d=bindingDigest(profile,now);
 assert.match(d,/^[a-f0-9]{64}$/);assert.equal(runtimeBindingDigest(env,now),d);
 assert.deepEqual(verifyRequestBinding(env,d,now),{required:true,digest:d});
 assert.equal(runtimeBindingDigest({...env,DATABASE_URL:env.DATABASE_URL.replace("synthetic@","different@")},now),d);
});
test("reject stale deployment, branch, lease, URL and missing/wrong proof",()=>{
 const d=bindingDigest(profile,now);
 for(const patch of [{VERCEL_DEPLOYMENT_ID:"dpl_Other"},{VERCEL_PROJECT_ID:"prj_other"},{VERCEL_GIT_COMMIT_REF:"other"},{VERCEL_ENV:"production"},{AGENCY_OPERATIONAL_BRANCH_ID:"br-different-123"},{AGENCY_OPERATIONAL_LEASE_EXPIRES_AT:"2026-12-07T11:59:00Z"},{DATABASE_URL:env.DATABASE_URL.replace(host,"ep-different-123.c-2.sa-east-1.aws.neon.tech")},{AGENCY_OPERATIONAL_API_ENABLED:"false"}])assert.equal(verifyRequestBinding({...env,...patch},d,now).digest,null);
 assert.equal(verifyRequestBinding(env,null,now).digest,null);
 assert.deepEqual(verifyRequestBinding({...env,AGENCY_OPERATIONAL_API_ENABLED:"false"},null,now),{required:false,digest:null});
 assert.equal(verifyRequestBinding({...env,AGENCY_OPERATIONAL_API_ENABLED:"false"},d,now).digest,null);
 assert.equal(verifyRequestBinding(env,"0".repeat(64),now).digest,null);
 assert.equal(verifyRequestBinding(env,d,Date.parse(lease)).digest,null);
 assert.deepEqual(verifyRequestBinding({...env,VERCEL_GIT_COMMIT_REF:"other"},null,now),{required:false,digest:null});
});
