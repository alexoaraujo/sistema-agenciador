#!/usr/bin/env bash
set -euo pipefail
umask 077

REPO="alexoaraujo/sistema-agenciador"
APPROVED_SHA="65e5d6469419d5a367868ae2f81dcdc74ba44d18"
PREVIEW_BRANCH="peos-postmerge-preview-main-20261208"
DEPLOYMENT_ID="dpl_7g26voNApK7isUQ4fLoa9wyhTjt4"
APP_BASE_URL="https://sistema-agenciador-peos-p2-git-peos-postmerge-previ-4d4230-aoa4.vercel.app"
BRANCH_ID="br-damp-violet-b69ymore"
ENDPOINT_ID="ep-rough-brook-b6fu5urg"
DB_HOST="ep-rough-brook-b6fu5urg.c-2.sa-east-1.aws.neon.tech"
LEASE_EXPIRES_AT="2026-12-08T16:44:49Z"

command -v gh >/dev/null 2>&1 || { echo "HOLD_GH_CLI_MISSING"; exit 1; }
gh auth status >/dev/null
gh repo view "$REPO" >/dev/null

set_variable() {
  local environment="$1" name="$2" value="$3"
  gh variable set "$name" --repo "$REPO" --env "$environment" --body "$value" >/dev/null
}

set_secret() {
  local environment="$1" name="$2" value="$3"
  printf '%s' "$value" | gh secret set "$name" --repo "$REPO" --env "$environment" >/dev/null
}

read_secret() {
  local prompt="$1" variable_name="$2" value=""
  IFS= read -r -s -p "$prompt: " value
  printf '\n' >&2
  printf -v "$variable_name" '%s' "$value"
  unset value
}

for environment in AGENCY-P2-PostMerge-Probe AGENCY-P2-PostMerge-E2E; do
  set_variable "$environment" AGENCY_E2E_APPROVED_SHA "$APPROVED_SHA"
  set_variable "$environment" AGENCY_P2_BRANCH_ID "$BRANCH_ID"
  set_variable "$environment" AGENCY_P2_ENDPOINT_ID "$ENDPOINT_ID"
  set_variable "$environment" AGENCY_P2_DB_HOST "$DB_HOST"
  set_variable "$environment" AGENCY_P2_LEASE_EXPIRES_AT "$LEASE_EXPIRES_AT"
done

set_variable AGENCY-P2-PostMerge-E2E AGENCY_E2E_DEPLOYMENT_ID "$DEPLOYMENT_ID"
set_variable AGENCY-P2-PostMerge-E2E APP_BASE_URL "$APP_BASE_URL"

read_secret "Direct runtime DATABASE_URL for $DB_HOST (agenciador_runtime_login; sslmode=verify-full; channel_binding=require)" RUNTIME_URL
[[ "$RUNTIME_URL" =~ ^postgres(ql)?://agenciador_runtime_login:[^@]+@\${ENDPOINT_ID}\.c-2\.sa-east-1\.aws\.neon\.tech/agenciador_db\?sslmode=verify-full\&channel_binding=require$ ]] || { unset RUNTIME_URL; echo "HOLD_RUNTIME_URL_BINDING"; exit 1; }

read_secret "Direct concurrency DATABASE_URL for $DB_HOST (agenciador_concurrency_login; sslmode=verify-full; channel_binding=require)" CONCURRENCY_URL
[[ "$CONCURRENCY_URL" =~ ^postgres(ql)?://agenciador_concurrency_login:[^@]+@\${ENDPOINT_ID}\.c-2\.sa-east-1\.aws\.neon\.tech/agenciador_db\?sslmode=verify-full\&channel_binding=require$ ]] || { unset RUNTIME_URL CONCURRENCY_URL; echo "HOLD_CONCURRENCY_URL_BINDING"; exit 1; }

read_secret "Neon read-only metadata API token" NEON_TOKEN
read_secret "Vercel read-only token" VERCEL_TOKEN
read_secret "Auth0 owner E2E username" AUTH0_USERNAME
read_secret "Auth0 owner E2E password" AUTH0_PASSWORD
read_secret "Auth0 E2E Management API client ID" AUTH0_MGMT_ID
read_secret "Auth0 E2E Management API client secret" AUTH0_MGMT_SECRET

set_secret AGENCY-P2-PostMerge-Probe AGENCY_P2_RUNTIME_DATABASE_URL "$RUNTIME_URL"
set_secret AGENCY-P2-PostMerge-Probe AGENCY_NEON_CONCURRENCY_DATABASE_URL "$CONCURRENCY_URL"
set_secret AGENCY-P2-PostMerge-Probe AGENCY_P2_NEON_METADATA_TOKEN "$NEON_TOKEN"

set_secret AGENCY-P2-PostMerge-E2E AGENCY_P2_NEON_METADATA_TOKEN "$NEON_TOKEN"
set_secret AGENCY-P2-PostMerge-E2E VERCEL_READ_TOKEN "$VERCEL_TOKEN"
set_secret AGENCY-P2-PostMerge-E2E AUTH0_OWNER_USERNAME "$AUTH0_USERNAME"
set_secret AGENCY-P2-PostMerge-E2E AUTH0_OWNER_PASSWORD "$AUTH0_PASSWORD"
set_secret AGENCY-P2-PostMerge-E2E AUTH0_E2E_MGMT_CLIENT_ID "$AUTH0_MGMT_ID"
set_secret AGENCY-P2-PostMerge-E2E AUTH0_E2E_MGMT_CLIENT_SECRET "$AUTH0_MGMT_SECRET"

unset RUNTIME_URL CONCURRENCY_URL NEON_TOKEN VERCEL_TOKEN AUTH0_USERNAME AUTH0_PASSWORD AUTH0_MGMT_ID AUTH0_MGMT_SECRET

for environment in AGENCY-P2-PostMerge-Probe AGENCY-P2-PostMerge-E2E; do
  echo "===== $environment ====="
  gh api "repos/$REPO/environments/$environment/variables?per_page=100" --jq '[.variables[].name] | sort'
  gh api "repos/$REPO/environments/$environment/secrets?per_page=100" --jq '[.secrets[].name] | sort'
done

echo "PASS_POSTMERGE_ENVIRONMENT_BINDINGS_AND_SECRET_NAMES"
echo "NOTE: Set APP_BASE_URL, AUTH0_CLIENT_ID, AUTH0_CLIENT_SECRET, AUTH0_SECRET and AGENCY_OWNER_SUB as branch-scoped Preview variables in Vercel."
echo "NOTE: Seed agency.owner_identity with the verified Auth0 issuer/subject before enabling AGENCY_OPERATIONAL_API_ENABLED."
echo "NOTE: No secret values were printed."
