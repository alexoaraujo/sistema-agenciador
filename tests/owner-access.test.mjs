import test from "node:test";
import assert from "node:assert/strict";
import { ownerAccess } from "../lib/owner-access.ts";
const cfg = {issuer:"https://example.auth0.com/",subject:"auth0|owner"};
test("anonymous returns 401",()=>assert.equal(ownerAccess(null,cfg),401));
test("different subject returns 403",()=>assert.equal(ownerAccess({user:{sub:"auth0|other"}},cfg),403));
test("different issuer returns 403",()=>assert.equal(ownerAccess({user:{sub:cfg.subject,iss:"https://other.auth0.com/"}},cfg),403));
test("SDK-validated owner returns 200",()=>assert.equal(ownerAccess({user:{sub:cfg.subject}},cfg),200));
test("missing subject returns 401",()=>assert.equal(ownerAccess({user:{}},cfg),401));
