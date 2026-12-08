# PEOS — trusted PR58 Live E2E and protected admission

## Purpose

This workflow is a main-only, credential-bearing controller for PR #58. It never checks out or executes PR #58 or PR #62 source on the privileged runner. The candidate is represented only by exact GitHub object IDs, a reviewed manifest, a READY Vercel deployment, and protected Environment evidence.

## Required dispatch inputs

Dispatch `.github/workflows/peos-premerge58-live-e2e.yml` from `main` with:

| Input | Exact value for the currently reviewed candidate |
|---|---|
| `executor_sha` | Current `main` SHA; must equal `github.sha` |
| `candidate_head` | `1d7af21ad116ff8e833f243cc9c0273abde832a2` |
| `candidate_merge` | `ffba4305cc927bf50cea96117931e6460ff84e8c` |
| `candidate_tree` | `ebfd83dac51abbe68ca907fe923fd1191ce3e6e0` |
| `deployment_id` | Exact immutable P2 Preview deployment ID in READY state |

Any changed main SHA, PR head, merge SHA, tree, branch, deployment, or attempt is rejected.

## Protected Environment

Environment: `AGENCY-P2-PreMerge-E2E-PR58`

Required reviewer: sole maintainer (GitHub user ID `325264809`); self-review allowed; administrator bypass disabled; deployment branch policy restricted to `main`.

Variables:
- `AGENCY_E2E_MAIN_SHA`
- `AGENCY_E2E_HEAD_SHA`
- `AGENCY_E2E_APPROVED_SHA`
- `AGENCY_E2E_DEPLOYMENT_ID`
- `APP_BASE_URL`
- `AGENCY_P2_NEON_PROJECT_ID`
- `AGENCY_P2_BRANCH_ID`
- `AGENCY_P2_ENDPOINT_ID`
- `AGENCY_P2_DB_HOST`
- `AGENCY_P2_LEASE_EXPIRES_AT`

Secrets:
- `VERCEL_READ_TOKEN`
- `AGENCY_P2_NEON_METADATA_TOKEN`
- `AUTH0_OWNER_USERNAME`
- `AUTH0_OWNER_PASSWORD`
- `AUTH0_E2E_MGMT_CLIENT_ID`
- `AUTH0_E2E_MGMT_CLIENT_SECRET`

No secret values belong in repository variables, files, PR comments, or dispatch inputs.

## Execution and admission semantics

1. Credential-free contract and Chromium callback checks run first.
2. Main-only preflight validates PR #58 is still open and Draft, exact base/head/merge/tree ancestry, all ten required CI workflows, manifest overlay, Environment policy, and deployment branch.
3. The live job waits for native Environment approval, then rechecks the exact approval and runs Neon metadata attestation, Vercel immutable deployment/configuration readback, Auth0 owner/non-owner login, five APIs, 401/403/200, logout and session expiration.
4. The run deletes only its own temporary Auth0 identity, verifies absence, re-attests Neon, and rechecks the exact main and Preview alias.
5. Only after every job and cleanup step succeeds does the publisher re-read the run, jobs, PR, main, merge commit, and CI. It publishes the success status `peos-protected-admission` on the exact PR #58 head SHA and verifies the status readback.
6. Missing, stale, skipped, failed, or mismatched evidence prevents publication. No positive status is emitted on HOLD.

The workflow does not merge PR #58 or PR #62, modify rulesets, alter Production, or enable a non-Preview deployment. A successful admission status is evidence only; integration still requires a separate maintainer decision.
