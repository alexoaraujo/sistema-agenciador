import test from "node:test";
import * as premerge56 from "../scripts/e2e/premerge56-binding.mjs";
import assert from "node:assert/strict";
import {bindingDigest,runtimeBindingDigest,verifyRequestBinding,project,branch,previewBranchOrigin,deploymentOrigin,dedicatedOrigin} from "../lib/postmerge-runtime-binding.mjs";
const now=Date.parse("2026-12-07T11:00:00Z"),sha="a".repeat(40),endpoint="ep-synthetic-123",host=endpoint+".c-2.sa-east-1.aws.neon.tech",lease="2026-12-07T12:00:00Z";
const branchAlias="https://sistema-agenciador-peos-p2-git-peos-postmerge-preview-aoa4.vercel.app",urlHost="sistema-agenciador-peos-p2-abc123456-aoa4.vercel.app";
const profile={origin:"https://"+urlHost,deployment:"dpl_Test",sha,neonBranch:"br-synthetic-123",endpoint,host,lease};
const env={APP_BASE_URL:branchAlias,VERCEL_URL:urlHost,VERCEL_PROJECT_ID:project,VERCEL_GIT_COMMIT_REF:branch,VERCEL_DEPLOYMENT_ID:profile.deployment,VERCEL_GIT_COMMIT_SHA:sha,VERCEL_ENV:"preview",AGENCY_OPERATIONAL_API_ENABLED:"true",AGENCY_OPERATIONAL_BRANCH_ID:profile.neonBranch,AGENCY_OPERATIONAL_ENDPOINT_ID:endpoint,AGENCY_OPERATIONAL_APPROVED_SHA:sha,AGENCY_OPERATIONAL_LEASE_EXPIRES_AT:lease,AGENCY_OPERATIONAL_DB_HOST:host,AGENCY_DB_HOST:host,DATABASE_URL:"postgresql://agenciador_runtime_login:synthetic@"+host+"/agenciador_db?sslmode=verify-full&channel_binding=require"};
test("runtime and protected expected binding agree without including credentials",()=>{
 const d=bindingDigest(profile,now);
 assert.match(d,/^[a-f0-9]{64}$/);assert.equal(runtimeBindingDigest(env,now),d);
 assert.deepEqual(verifyRequestBinding(env,d,now),{required:true,digest:d});
 assert.equal(runtimeBindingDigest({...env,DATABASE_URL:env.DATABASE_URL.replace("synthetic@","different@")},now),d);
});
test("reject stale deployment, branch, lease, URL and missing/wrong proof",()=>{
 const d=bindingDigest(profile,now);
 for(const patch of [{VERCEL_URL:"sistema-agenciador-peos-p2-other123-aoa4.vercel.app"},{VERCEL_URL:new URL(branchAlias).hostname},{APP_BASE_URL:"https://wrong.example"},{VERCEL_DEPLOYMENT_ID:"dpl_Other"},{VERCEL_PROJECT_ID:"prj_other"},{VERCEL_GIT_COMMIT_REF:"other"},{VERCEL_ENV:"production"},{AGENCY_OPERATIONAL_BRANCH_ID:"br-different-123"},{AGENCY_OPERATIONAL_LEASE_EXPIRES_AT:"2026-12-07T11:59:00Z"},{DATABASE_URL:env.DATABASE_URL.replace(host,"ep-different-123.c-2.sa-east-1.aws.neon.tech")},{AGENCY_OPERATIONAL_API_ENABLED:"false"}])assert.equal(verifyRequestBinding({...env,...patch},d,now).digest,null);
 assert.equal(verifyRequestBinding(env,null,now).digest,null);
 assert.deepEqual(verifyRequestBinding({...env,AGENCY_OPERATIONAL_API_ENABLED:"false"},null,now),{required:false,digest:null});
 assert.equal(verifyRequestBinding({...env,AGENCY_OPERATIONAL_API_ENABLED:"false"},d,now).digest,null);
 assert.equal(verifyRequestBinding(env,"0".repeat(64),now).digest,null);
 assert.equal(verifyRequestBinding(env,d,Date.parse(lease)).digest,null);
 assert.deepEqual(verifyRequestBinding({...env,VERCEL_GIT_COMMIT_REF:"other"},null,now),{required:false,digest:null});
});

test("dedicated origin requires system deployment URL, exact project and Preview sentinel",()=>{
 assert.equal(previewBranchOrigin(branchAlias),branchAlias);
 assert.equal(dedicatedOrigin(env),profile.origin);
 for(const host of [new URL(branchAlias).hostname,"evil.vercel.app","sistema-agenciador-peos-p2-abc123456-aoa4.vercel.app.evil.example","sistema-agenciador-abc123456-aoa4.vercel.app:443",undefined])assert.equal(deploymentOrigin(host),null);
 for(const patch of [{VERCEL_ENV:"production"},{VERCEL_PROJECT_ID:"wrong"},{VERCEL_DEPLOYMENT_ID:undefined},{VERCEL_URL:undefined},{APP_BASE_URL:undefined}])assert.equal(dedicatedOrigin({...env,...patch}),null);
 assert.equal(bindingDigest({...profile,origin:branchAlias},now),null);
 assert.equal(previewBranchOrigin("https://sistema-agenciador-git-peos-postmerge-preview-aoa4.vercel.app"),null);
});

test("premerge56 binding matches the real isolated P2 project, branch alias and deployment origin",()=>{
 assert.equal(premerge56.project,project);
 assert.equal(premerge56.branch,branch);
 assert.equal(premerge56.branchOrigin,branchAlias);
 assert.equal(premerge56.deploymentOrigin(urlHost),profile.origin);
 assert.equal(premerge56.deploymentOrigin(new URL(branchAlias).hostname),null);
 assert.equal(premerge56.deploymentOrigin("sistema-agenciador-abc123456-aoa4.vercel.app"),null);
 assert.equal(premerge56.dedicatedOrigin(env),profile.origin);
 assert.equal(premerge56.dedicatedOrigin({...env,VERCEL_PROJECT_ID:"prj_nonexistent"}),null);
 assert.equal(premerge56.dedicatedOrigin({...env,VERCEL_PROJECT_ID:"prj_3vdcS8oG8Hp0UGdbFt6fgWbbeiEP"}),null);
 assert.equal(premerge56.dedicatedOrigin({...env,APP_BASE_URL:"https://sistema-agenciador-git-peos-postmerge-preview-aoa4.vercel.app"}),null);
 assert.equal(premerge56.dedicatedOrigin({...env,VERCEL_URL:"sistema-agenciador-abc123456-aoa4.vercel.app"}),null);
});
