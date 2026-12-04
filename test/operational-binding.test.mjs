import test from "node:test";
import assert from "node:assert/strict";
import {operationalBinding} from "../lib/operational-binding.mjs";
const now=Date.parse("2026-11-30T19:00:00Z"),sha="a".repeat(40),host="ep-synthetic-123.c-2.sa-east-1.aws.neon.tech";
const url="postgresql://agenciador_runtime_login:synthetic@"+host+"/agenciador_db?sslmode=verify-full&channel_binding=require";
const valid={VERCEL_ENV:"preview",AGENCY_OPERATIONAL_API_ENABLED:"true",AGENCY_OPERATIONAL_BRANCH_ID:"br-synthetic-123",AGENCY_OPERATIONAL_ENDPOINT_ID:"ep-synthetic-123",AGENCY_OPERATIONAL_APPROVED_SHA:sha,VERCEL_GIT_COMMIT_SHA:sha,AGENCY_OPERATIONAL_LEASE_EXPIRES_AT:"2026-11-30T20:00:00Z",AGENCY_OPERATIONAL_DB_HOST:host,AGENCY_DB_HOST:host,DATABASE_URL:url};
test("explicit exact-SHA Preview lease and direct runtime URL",()=>assert.ok(operationalBinding(valid,now)));
test("reject incomplete, expired, production and mismatched bindings",()=>{
 for(const patch of [{VERCEL_ENV:"production"},{VERCEL_ENV:"development"},{AGENCY_OPERATIONAL_API_ENABLED:"false"},{AGENCY_OPERATIONAL_BRANCH_ID:"br-muddy-sound-b6kuslay"},{AGENCY_OPERATIONAL_ENDPOINT_ID:"ep-fragrant-poetry-b69sk7pk"},{AGENCY_OPERATIONAL_LEASE_EXPIRES_AT:"2026-11-30T19:00:00Z"},{AGENCY_OPERATIONAL_LEASE_EXPIRES_AT:"2026-12-02T20:00:00Z"},{AGENCY_OPERATIONAL_LEASE_EXPIRES_AT:"2026-11-31T20:00:00Z"},{VERCEL_GIT_COMMIT_SHA:"b".repeat(40)},{AGENCY_DB_HOST:"other.neon.tech"},{AGENCY_OPERATIONAL_DB_HOST:undefined}])assert.equal(operationalBinding({...valid,...patch},now),null);
 for(const k of Object.keys(valid))assert.equal(operationalBinding({...valid,[k]:undefined},now),null,k);
});
test("reject pooler, privileged identity, malformed or extra parameters",()=>{
 for(const bad of [url.replace(host,host.replace(".","-pooler.")),url.replace("agenciador_runtime_login","agenciador_owner"),url.replace("verify-full","require"),url.replace("&channel_binding=require",""),url+"&options=x",url+"&sslmode=verify-full",url.replace("/agenciador_db","/other"),url+"#fragment"])assert.equal(operationalBinding({...valid,DATABASE_URL:bad},now),null);
});
