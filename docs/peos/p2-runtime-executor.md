# PEOS P2 — protected runtime executor

## Scope

This is an infrastructure-only addition to the default branch. It adds the protected, read-only PostgreSQL 19/libpq runtime attestation workflow and its pinned toolchain. It deliberately does **not** add application routes, UI, business modules, database migration SQL, or enable operational APIs.

The seven migration SHA-256 values are pinned in `scripts/validation/agency-p2-runtime.py`. The protected runtime role calls the SECURITY DEFINER function `agency.migration_history_matches(jsonb)`, which verifies seven rows, a single source commit, and the exact hash map without granting direct SELECT on the ledger. The exact source commit and physical row counts are checked separately through Neon owner-level readback before and after the protected probe. This avoids granting runtime visibility or bypassing RLS.

## Protected Environment binding — refresh before dispatch

Environment: `AGENCY-P2-Runtime-Preflight`

The following protection settings are the last recorded readback, not a fresh check from this update. Re-read the Environment page before dispatch.

- Allowed branch: `main` only
- Required reviewer: `alexoaraujo`
- Administrative bypass: disabled
- Self-review: currently permitted
- Variables (non-secret):
  - `AGENCY_P2_BRANCH_ID=br-delicate-hat-b6ge4zrf`
  - `AGENCY_P2_ENDPOINT_ID=ep-gentle-sunset-b62sb1h5`
  - `AGENCY_P2_DB_HOST=ep-gentle-sunset-b62sb1h5.c-2.sa-east-1.aws.neon.tech`
  - `AGENCY_P2_LEASE_EXPIRES_AT=2026-12-03T00:00:00Z`
- Secret names present (values are not readable by GitHub):
  - `AGENCY_P2_RUNTIME_DATABASE_URL`
  - `AGENCY_P2_NEON_METADATA_TOKEN`

The runtime URL must be for `agenciador_runtime_login`, the exact direct host above, database `agenciador_db`, and exactly `sslmode=verify-full&channel_binding=require`. The metadata token must allow read-only access to the specified Neon project's branch and endpoint metadata. The protected job never prints either secret.

**Important:** the Neon lease was extended after the previous protected Environment readback. Before dispatch, update `AGENCY_P2_LEASE_EXPIRES_AT` in `AGENCY-P2-Runtime-Preflight` to exactly `2026-12-03T00:00:00Z` and re-read the branch/endpoint IDs and host. Do not assume the GitHub Environment variable changed when the Neon lease was extended. Secret values remain masked; do not paste them into PRs or chat.

## Exact P2 database binding — current Neon readback

- Neon project: `shiny-waterfall-35503890`
- Branch: `peos-p2-runtime-20261201-2132` / `br-delicate-hat-b6ge4zrf`
- Parent: Production branch `br-muddy-sound-b6kuslay` (the probe only reads the child)
- Endpoint: `ep-gentle-sunset-b62sb1h5`
- Lease expiry: `2026-12-03T00:00:00Z`
- PostgreSQL: `19.0`
- Migration bootstrap source commit: `8a7947fc7b40fe62a3191d4c67e1306a8061f7ae`

The protected probe checks the exact project, parent, branch ID/name/state/expiry, endpoint ID/host/type/state, direct libpq connection, TLS verification, required channel binding, runtime role membership/flags, ten-table RLS/FORCE RLS and ownership, the five exact runtime read policies, owner-function security properties, and the seven migration hashes through the privileged ledger-attestation function. It does not directly query the protected migration ledger or business rows as runtime. Physical zero-row counts and the exact source commit are independently verified through Neon owner-level readback before and after the protected job. The probe runs a read-only transaction and removes its ephemeral libpq container and environment file.

Current owner-level readback on the runtime branch shows seven migration rows (`0001`–`0007`), one source commit (`8a7947fc7b40fe62a3191d4c67e1306a8061f7ae`), PostgreSQL 19, and the direct unpooled endpoint above. The branch and endpoint are disposable; do not delete them before the protected probe and subsequent zero-residue verification.

## Protected probe execution — current lease evidence / exact revision HOLD

Protected runtime probe [46792287677](https://github.com/alexoaraujo/sistema-agenciador/actions/runs/46792287677/job/143168344903) on main SHA `141f8c7f2985d7a9993c5d9919c4f7f4943441c5` explicitly logged lease `2026-12-03T00:00:00Z` and passed `PASS_P2_METADATA_AND_URL_CONTRACT` and `PASS_P2_DIRECT_TLS_PG19_RUNTIME_RLS_MANIFEST_READ_ONLY`. The runtime workflow and Python probe blobs match current protected main. This is current-lease evidence, not a fresh run on the PR SHA. On 2026-12-02 a separate Neon readback confirmed the same isolated endpoint, PostgreSQL 19, ten FORCE RLS tables, seven migration rows, zero business/identity/audit rows visible to the database owner, and a restricted runtime login with SET membership and zero direct DML table privileges. Current GitHub Environment protection and variable readback remains unavailable; do not delete the branch before dependent configuration is retired or replaced.

Before dispatch:
1. Re-read the `AGENCY-P2-Runtime-Preflight` Environment protection rules and exact variable names.
2. Confirm the Neon branch, endpoint, host, and lease expiry against live metadata; update `AGENCY_P2_LEASE_EXPIRES_AT` to the exact current lease value if necessary.
3. Confirm the masked runtime URL is bound to `agenciador_runtime_login`, database `agenciador_db`, the direct host above, and exactly `sslmode=verify-full&channel_binding=require`.
4. Open GitHub Actions → **Agency P2 direct runtime preflight** and select **Run workflow** on branch `main`.
5. Enter the exact current `main` SHA in `approved_sha`.
6. Approve the protected Environment only after confirming the exact SHA and fresh Environment readback.
7. Verify the direct libpq probe passes, then perform owner-level zero-row and zero-residue readback before deleting the runtime branch/endpoint.

The PR #12 branch did not execute a real Auth0 E2E. The real Auth0 login, anonymous 401, non-owner 403, owner CRUD 2xx, logout/expiry 401, audit, concurrency, rollback, and zero-residue tests remain separate gates.

## Release boundary

This probe is not the deployed CRUD HTTP E2E. A dedicated P2 Preview still requires its own branch-scoped runtime configuration and isolated Auth0 Preview credentials, followed by anonymous 401, non-owner 403, owner CRUD 2xx, logout/expiry 401, audit, concurrency, rollback, and zero-residue checks.

No Production connection is used. No Production schema or data is changed. Production remains HOLD.
