import test from "node:test";
import assert from "node:assert/strict";
import {operationalBinding} from "../lib/operational-binding.mjs";
const now=Date.parse("2026-12-08T09:00:00Z");
const project="steep-fog-20143280",branch="br-rapid-poetry-b6elpw4l",endpoint="ep-bitter-cherry-b659o58n";
const host="ep-bitter-cherry-b659o58n.c-2.sa-east-1.aws.neon.tech",sha="a".repeat(40);
const url="postgresql://agenciador_runtime_login:synthetic@"+host+"/agenciador?sslmode=verify-full&channel_binding=require";
const valid={VERCEL_ENV:"preview",AGENCY_OPERATIONAL_API_ENABLED:"true",AGENCY_OPERATIONAL_NEON_PROJECT_ID:project,AGENCY_OPERATIONAL_BRANCH_ID:branch,AGENCY_OPERATIONAL_ENDPOINT_ID:endpoint,AGENCY_OPERATIONAL_APPROVED_SHA:sha,VERCEL_GIT_COMMIT_SHA:sha,AGENCY_OPERATIONAL_LEASE_EXPIRES_AT:"2026-12-09T08:46:14Z",AGENCY_OPERATIONAL_DB_HOST:host,AGENCY_DB_HOST:host,DATABASE_URL:url};
test("exact isolated Neon P2 identity and direct runtime URL",()=>assert.ok(operationalBinding(valid,now)));
test("reject production, baseline, old project, wrong endpoint, expired lease and missing values",()=>{
 for(const patch of [{VERCEL_ENV:"production"},{VERCEL_ENV:"development"},{AGENCY_OPERATIONAL_API_ENABLED:"false"},{AGENCY_OPERATIONAL_NEON_PROJECT_ID:"shiny-waterfall-35503890"},{AGENCY_OPERATIONAL_BRANCH_ID:"br-muddy-sound-b6kuslay"},{AGENCY_OPERATIONAL_BRANCH_ID:"br-jolly-queen-b6lebjzw"},{AGENCY_OPERATIONAL_ENDPOINT_ID:"ep-fragrant-poetry-b69sk7pk"},{AGENCY_OPERATIONAL_ENDPOINT_ID:"ep-falling-term-b6mcknf5"},{AGENCY_OPERATIONAL_LEASE_EXPIRES_AT:"2026-12-08T09:00:00Z"},{AGENCY_OPERATIONAL_LEASE_EXPIRES_AT:"2026-12-10T09:00:00Z"},{AGENCY_OPERATIONAL_LEASE_EXPIRES_AT:"2026-11-31T20:00:00Z"},{VERCEL_GIT_COMMIT_SHA:"b".repeat(40)},{AGENCY_DB_HOST:"other.neon.tech"},{AGENCY_OPERATIONAL_DB_HOST:undefined}])assert.equal(operationalBinding({...valid,...patch},now),null);
 for(const k of Object.keys(valid))assert.equal(operationalBinding({...valid,[k]:undefined},now),null,k);
});
test("reject pooler, privileged role, weak TLS, extra parameters and wrong database",()=>{
 for(const bad of [url.replace(host,host.replace(".","-pooler.")),url.replace("agenciador_runtime_login","agenciador_owner"),url.replace("verify-full","require"),url.replace("&channel_binding=require",""),url+"&options=x",url+"&sslmode=verify-full",url.replace("/agenciador","/agenciador_db"),url+"#fragment"])assert.equal(operationalBinding({...valid,DATABASE_URL:bad},now),null);
});
