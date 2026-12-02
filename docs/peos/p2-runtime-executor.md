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

## Protected probe execution — current lease PASS / exact SHA note

Protected runtime probe [46792287677](https://github.com/alexoaraujo/sistema-agenciador/actions/runs/46792287677/job/143168344903) on main SHA `141f8c7f2985d7a9993c5d9919c4f7f4943441c5` passed dispatch authorization and the protected-probe job for lease `2026-12-03T00:00:00Z`. The workflow, Python probe, and handoff toolchain blobs are identical on current protected main SHA `e35921a3e2ac7428782d26ecdae96d78b0e335f3`. The probe validated the exact Neon branch, endpoint, host, PostgreSQL 19, direct TLS `verify-full`, `channel_binding=require`, runtime role/RLS, and migration manifest. The run is code-equivalent to current main, but its recorded head SHA is `141f8c7`; it is not a dispatch on the exact `e35921a` commit. The current branch now has one owner identity, seven migrations, zero active business rows, two archived rows per business resource, two cancelled freights, and 34 audit events after the real Preview E2E.

The current-lease protected runtime probe has passed. A fresh dispatch on the exact current main SHA `e35921a3e2ac7428782d26ecdae96d78b0e335f3` is still optional if the release policy requires an exact-head run rather than code-equivalent attestation; the relevant workflow and probe blobs are identical to the successful run. Do not bypass the Environment gate.

The exclusive branch-scoped P2 Preview and real Auth0 E2E are now complete. Run [46845685043](https://github.com/alexoaraujo/sistema-agenciador/actions/runs/46845685043) passed anonymous 401, non-owner 403, owner 200, real create/read/update/archive/cancel operations for all five APIs against Neon PostgreSQL 19 schema 0007, logout 401, natural session expiry 401, and deletion/absence verification for the temporary Auth0 user. Post-run Neon readback confirmed zero active test business rows; archived/cancelled records and append-only audit history remain on the disposable branch until lease expiry.

## Release boundary

No Production connection was used. No Production schema or data was changed. The P2 Preview uses only the disposable runtime branch and branch-scoped Preview variables. Keep the branch until its lease expires at `2026-12-03T00:00:00Z`, then verify the branch and endpoint are absent. The single-maintainer exception does not bypass the protected Environment approval or any technical gate. Production remains HOLD.
