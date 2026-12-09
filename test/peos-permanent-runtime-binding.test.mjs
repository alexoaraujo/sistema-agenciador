import test from "node:test";
import assert from "node:assert/strict";
import {runtimeDatabaseBinding} from "../lib/database-binding.mjs";
import {operationalBinding} from "../lib/operational-binding.mjs";
const now=Date.parse("2026-12-09T13:15:00Z"),sha="a".repeat(40);
const host="ep-old-recipe-b6ejcurh.c-2.sa-east-1.aws.neon.tech";
const url="postgresql://agenciador_runtime_login:synthetic@"+host+"/agenciador?sslmode=verify-full&channel_binding=require";
const valid={AGENCY_RUNTIME_PROFILE:"permanent-preview",VERCEL_ENV:"preview",VERCEL_GIT_COMMIT_REF:"preview",
 VERCEL_PROJECT_ID:"prj_I7D83LpNZQRk3i2ljbeiCFNqTCkx",AGENCY_OPERATIONAL_API_ENABLED:"true",
 AGENCY_OPERATIONAL_BRANCH_ID:"br-quiet-feather-b6j6fdvc",AGENCY_OPERATIONAL_ENDPOINT_ID:"ep-old-recipe-b6ejcurh",
 AGENCY_OPERATIONAL_APPROVED_SHA:sha,VERCEL_GIT_COMMIT_SHA:sha,AGENCY_OPERATIONAL_AUTHORIZATION_ISSUED_AT:"2026-12-09T13:00:00Z",
 AGENCY_OPERATIONAL_LEASE_EXPIRES_AT:"2026-12-09T14:00:00Z",AGENCY_OPERATIONAL_DB_HOST:host,AGENCY_DB_HOST:host,DATABASE_URL:url};
test("exact permanent Preview profile applies to owner and operational paths",()=>{
 assert.deepEqual(runtimeDatabaseBinding(valid,now),{connection:url,host});
 assert.deepEqual(operationalBinding(valid,now),{connection:url});
});
for(const key of Object.keys(valid))test("reject absent "+key,()=>{
 const e={...valid};delete e[key];
 assert.equal(runtimeDatabaseBinding(e,now),null);assert.equal(operationalBinding(e,now),null);
});
for(const [label,patch] of [
 ["production",{VERCEL_ENV:"production"}],["development",{VERCEL_GIT_COMMIT_REF:"development"}],
 ["original project",{VERCEL_PROJECT_ID:"prj_3vdcS8oG8Hp0UGdbFt6fgWbbeiEP"}],
 ["wrong SHA",{VERCEL_GIT_COMMIT_SHA:"b".repeat(40)}],["wrong branch",{AGENCY_OPERATIONAL_BRANCH_ID:"br-royal-moon-b6mpjt1v"}],
 ["wrong endpoint",{AGENCY_OPERATIONAL_ENDPOINT_ID:"ep-plain-mountain-b6yk11kh"}],
 ["future authorization",{AGENCY_OPERATIONAL_AUTHORIZATION_ISSUED_AT:"2026-12-09T13:16:00Z"}],
 ["expired",{AGENCY_OPERATIONAL_LEASE_EXPIRES_AT:"2026-12-09T13:15:00Z"}],
 ["overlong",{AGENCY_OPERATIONAL_LEASE_EXPIRES_AT:"2026-12-09T14:00:01Z"}],
 ["invalid date",{AGENCY_OPERATIONAL_LEASE_EXPIRES_AT:"2026-12-09T13:60:00Z"}],
 ["legacy fallback",{AGENCY_RUNTIME_PROFILE:"legacy-disposable"}],
 ["unknown profile",{AGENCY_RUNTIME_PROFILE:"other"}],
 ["legacy database",{DATABASE_URL:url.replace("/agenciador?","/agenciador_db?")}],
 ["privileged role",{DATABASE_URL:url.replace("runtime_login","owner")}],
 ["TLS downgrade",{DATABASE_URL:url.replace("verify-full","require")}],
 ["newline secret",{DATABASE_URL:url.replace("synthetic","%0A")}],
 ["duplicate options",{DATABASE_URL:url+"&sslmode=verify-full"}]
])test("reject "+label,()=>{const e={...valid,...patch};assert.equal(runtimeDatabaseBinding(e,now),null);assert.equal(operationalBinding(e,now),null)});
test("legacy mode cannot bind permanent hosts even with legacy database",()=>{
 const e={AGENCY_DB_HOST:host,DATABASE_URL:url.replace("/agenciador?","/agenciador_db?")};
 assert.equal(runtimeDatabaseBinding(e,now),null);
});
