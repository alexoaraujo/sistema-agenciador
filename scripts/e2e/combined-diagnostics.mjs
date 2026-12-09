import assert from "node:assert/strict";

const fixedCodes = new Set([
  "VERIFIED_PREVIEW_URL_REJECTED", "AUTH0_DOMAIN_REJECTED",
  "AUTH0_E2E_EMAIL_DOMAIN_REJECTED", "STALE_AUTH0_E2E_USER_ID_FILE",
  "VERCEL_TRUSTED_SOURCE_TOKEN_MISSING", "GITHUB_OIDC_REFRESH_CONFIGURATION_MISSING",
  "GITHUB_OIDC_REFRESH_TOKEN_INVALID", "GITHUB_OIDC_REFRESH_CLAIMS_INVALID",
  "GITHUB_OIDC_REFRESH_CLAIMS_REJECTED", "AUTH0_MANAGEMENT_TOKEN_INVALID",
  "AUTH0_TEMP_USER_ID_INVALID", "VERCEL_TRUSTED_SOURCE_CROSS_ORIGIN_REDIRECT_REJECTED",
  "AUTH0_LOGIN_ORIGIN_REJECTED", "AUTH0_CALLBACK_METHOD_OR_BODY_REJECTED",
  "AUTH0_CALLBACK_DESTINATION_REJECTED", "AUTH0_CALLBACK_INTERCEPTION_FAILED",
  "AUTH0_CALLBACK_REQUEST_NOT_OBSERVED",
]);
const httpPrefixes = [
  "GITHUB_OIDC_REFRESH_FAILED_", "AUTH0_MANAGEMENT_TOKEN_FAILED_",
  "AUTH0_TEMP_USER_CREATE_FAILED_", "VERCEL_DEPLOYMENT_PROTECTION_FAILED_",
  "AUTH0_CALLBACK_HTTP_FAILED_",
];
const phases = new Set([
  "INITIALIZATION", "AUTH0_MANAGEMENT_TOKEN", "AUTH0_CREATE_TEMP_NONOWNER",
  "VERCEL_PROTECTED_ACCESS", "FIXTURE_CLEANUP", "ANONYMOUS",
  "TEMPORARY_NON-OWNER", "CONFIGURED_OWNER", "NON-OWNER_AFTER_LOGOUT",
  "OWNER_AFTER_LOGOUT", "OWNER_BEFORE_NATURAL_EXPIRATION",
  "OWNER_AFTER_NATURAL_EXPIRATION", "EXPIRED_OWNER_REMAINS_UNAUTHORIZED",
  "FREIGHT_CANCEL", "FREIGHT_CANCELLED_READBACK",
]);
for (const actor of ["NONOWNER", "OWNER", "EXPIRY_OWNER"]) {
  for (const step of ["LOGIN_ROUTE", "AUTH0_PAGE", "IDENTIFIER_ENTERED", "PASSWORD_ENTERED",
    "CALLBACK_WAIT", "CALLBACK_CAPTURED", "CALLBACK_SUBMIT", "CALLBACK_ACCEPTED",
    "SESSION_REDIRECT", "SESSION_ESTABLISHED"]) phases.add(actor + "_" + step);
}
for (const actor of ["ANONYMOUS", "NON_OWNER"]) {
  for (const resource of ["COMPANIES", "DRIVERS", "VEHICLES", "LOADS", "FREIGHTS"]) {
    for (const method of ["GET", "POST"]) phases.add(actor + "_" + resource + "_" + method);
  }
}
for (const resource of ["COMPANY", "DRIVER", "VEHICLE", "LOAD", "FREIGHT",
  "COMPANIES", "DRIVERS", "VEHICLES", "LOADS", "FREIGHTS"]) {
  for (const action of ["CREATE", "UPDATE", "LIST", "ITEM", "ARCHIVE", "DOCUMENT_ATTESTATION"]) {
    phases.add(resource + "_" + action);
  }
}
phases.add("NON-OWNER_AFTER_LOGOUT_LOGOUT");
phases.add("OWNER_AFTER_LOGOUT_LOGOUT");

// Apenas códigos HTTP numéricos; nunca propagar corpo, URL, headers ou valores SQL.
const httpStatus = value => Number.isInteger(value) && value >= 100 && value <= 599;

export function assertOperationalHttpStatus(actual, expected) {
  if (!httpStatus(actual) || !httpStatus(expected)) throw new Error("OPERATIONAL_HTTP_STATUS_INVALID");
  if (actual !== expected) throw new Error("OPERATIONAL_HTTP_STATUS_" + actual + "_EXPECTED_" + expected);
}

export function safeDiagnostic(error, source) {
  const rawPhase = typeof source === "string" ? source.toUpperCase().replaceAll(" ", "_") : "";
  const phase = phases.has(rawPhase) ? rawPhase : "UNKNOWN_PHASE";
  const message = typeof error?.message === "string" ? error.message : "";
  let code = "UNCLASSIFIED_FAILURE";
  if (error?.name === "TimeoutError") code = "PLAYWRIGHT_TIMEOUT";
  else if (error?.code === "ERR_ASSERTION") code = "ASSERTION_FAILED";
  else if (fixedCodes.has(message)) code = message;
  else if (message === "OPERATIONAL_HTTP_STATUS_INVALID" || /^OPERATIONAL_HTTP_STATUS_[1-5][0-9]{2}_EXPECTED_[1-5][0-9]{2}$/.test(message)) code = message;
  else if (httpPrefixes.some(prefix => message.startsWith(prefix) &&
    /^[1-5][0-9]{2}$/.test(message.slice(prefix.length)))) code = message;
  else if (message.startsWith("P2_FIXTURE_CLEANUP_FAILED_")) code = "P2_FIXTURE_CLEANUP_FAILED";
  // Never publish arbitrary error names, messages, assertion values or browser data.
  return {code, phase};
}

export function diagnosticSelftest() {
  assert.deepEqual(safeDiagnostic({name:"TimeoutError",message:"SECRET"}, "OWNER_CALLBACK_WAIT"),
    {code:"PLAYWRIGHT_TIMEOUT",phase:"OWNER_CALLBACK_WAIT"});
  assert.deepEqual(safeDiagnostic({name:"SECRET",message:"SECRET123",actual:"TOKEN",expected:401}, "PRIVATE_TOKEN"),
    {code:"UNCLASSIFIED_FAILURE",phase:"UNKNOWN_PHASE"});
  assert.deepEqual(safeDiagnostic({message:"AUTH0_CALLBACK_HTTP_FAILED_401"}, "OWNER_CALLBACK_SUBMIT"),
    {code:"AUTH0_CALLBACK_HTTP_FAILED_401",phase:"OWNER_CALLBACK_SUBMIT"});
  assert.equal(safeDiagnostic({message:"AUTH0_CALLBACK_HTTP_FAILED_SECRET"}, "OWNER_CALLBACK_SUBMIT").code,
    "UNCLASSIFIED_FAILURE");
  assert.equal(safeDiagnostic({message:"P2_FIXTURE_CLEANUP_FAILED_SECRET"}, "FIXTURE_CLEANUP").code,
    "P2_FIXTURE_CLEANUP_FAILED");
  assert.deepEqual(safeDiagnostic({code:"ERR_ASSERTION",actual:123456789,expected:200}, "company create"),
    {code:"ASSERTION_FAILED",phase:"COMPANY_CREATE"});
  console.log("PASS_COMBINED_DIAGNOSTIC_REDACTION_SYNTHETIC");
}
