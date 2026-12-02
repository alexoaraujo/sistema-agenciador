# P2 independent custody provisioning — 2026-12-01

This runbook belongs to PR #12. It describes the isolated source/restore branches and the new protected executor. It does not authorize Production promotion or PR merge.

## Live Neon disposable branches

Project: `shiny-waterfall-35503890`  
Required parent: Production `br-muddy-sound-b6kuslay`  
Region: `sa-east-1`  
Compute: direct, unpooled, read-write, 0.25 CU

| Purpose | Branch ID | Endpoint ID | Host | Lease expiry (UTC) |
|---|---|---|---|---|
| Source | `br-polished-tooth-b6ke4bjm` | `ep-bold-pond-b6r2oaid` | `ep-bold-pond-b6r2oaid.c-2.sa-east-1.aws.neon.tech` | `2026-12-03T00:00:00Z` |
| Restore | `br-quiet-dust-b6udb4oq` | `ep-frosty-star-b601os19` | `ep-frosty-star-b601os19.c-2.sa-east-1.aws.neon.tech` | `2026-12-03T00:00:00Z` |

Both branches were read back as ready, non-default, unprotected direct children of Production. Both endpoints are read-write, active, disabled=false, and pooler_enabled=false.

The runtime isolation reference at provisioning time was branch `br-delicate-hat-b6ge4zrf`, endpoint `ep-gentle-sunset-b62sb1h5`. Its lease is separate and expires at `2026-12-03T00:00:00Z`; it must be renewed/replaced before a later custody dispatch if it has expired.

## Source branch state

The source branch is PostgreSQL 19. The seven migrations were applied atomically from migration source commit:

`8a7947fc7b40fe62a3191d4c67e1306a8061f7ae`

The ledger contains versions 0001–0007 with the canonical SHA-256 values. The source has exactly ten agency tables, RLS and FORCE RLS, owner ownership, ten `backup_snapshot_read` policies, and a dedicated `agenciador_backup_login` with NOINHERIT, no BYPASSRLS, no CREATEROLE, no CREATEDB, no replication, and no privileged role membership. SELECT on the ten tables and sequences is scoped to this login.

A synthetic fixture was inserted only into this disposable source branch: one company, driver, vehicle, load, freight, receipt, reversal, audit event, and owner identity. The commission ledger nets to zero. No Production rows were changed.

## Restore branch state

The restore branch is PostgreSQL 19 and has a separate empty database:

- Database: `agenciador_restore_db`
- Database owner: `agenciador_db_owner`
- Connection login: `agenciador_restore_login`
- Role: NOINHERIT, no BYPASSRLS, no CREATEROLE, no CREATEDB, no replication
- Membership: SET-only membership in `agenciador_owner`
- `agenciador_owner` has CREATE on this disposable database for the restore operation

The inherited `agenciador_db` database copy was deleted from this restore-only branch to avoid retaining an unnecessary Production clone. Only `agenciador_restore_db` remains. The target database was read back empty: no `agency` schema and no user tables. It has not yet received a remote restore.

## Protected workflow

New workflow: `.github/workflows/agency-p2-custody.yml`  
New executor: `scripts/validation/agency-p2-custody.py`

The workflow and executor were published to protected `main` by PR #13, squash commit `445ffcd6a318656db688ce0aec30b28b018f1a65`. The main workflow is manual-dispatch only. PR #12 retains its feature-branch copy for contract verification; do not dispatch until all protected Environment credentials and live B2 key scopes are reconciled.

At this PR head, the workflow and executor are committed only to the PR #12 branch (base `feat/p0-domain-foundation`), not to protected `main`. Its `workflow_dispatch` cannot run against protected environments until the workflow is separately reviewed and made available on `main`. PR CI validates only the secretless self-test; it does not access B2 or Neon environment secrets.

The executor is separate from the legacy `agency-external-backup.py`. The legacy workflow `.github/workflows/agency-external-backup.yml` is retired in this PR branch; its script remains only for secretless compatibility tests. The new P2 workflow is the only candidate for a live P2 custody run. It requires:
1. exact main SHA and the approved migration source SHA;
2. Neon metadata readback for source and restore branches/endpoints;
3. PostgreSQL URLs with `sslmode=verify-full` and `channel_binding=require`;
4. distinct B2 write, readback, and restore keys scoped to the private bucket/prefix;
5. AGE encryption, immutable B2 object version and COMPLIANCE retention;
6. independent readback fingerprint;
7. actual `pg_restore` into the empty remote PG19 restore database;
8. matching ten-table fingerprints, migration ledger, RLS, ACL, append-only triggers, and delivery evidence checks.

The workflow deliberately does not delete branches. Neon leases expire automatically; post-run readback must confirm that the source and restore branches/endpoints have disappeared. The B2 object remains under its configured Compliance retention.

## GitHub Environment reconciliation required before dispatch

The existing environments remain the intended trust boundaries:

- `AGENCY-Backup-Custody`
- `AGENCY-B2-Readback`
- `AGENCY-Restore-Validation`

Add these variables to both Backup and Restore environments:

| Variable | Value |
|---|---|
| `AGENCY_P2_CUSTODY_MIGRATION_SOURCE_SHA` | `8a7947fc7b40fe62a3191d4c67e1306a8061f7ae` |
| `AGENCY_P2_CUSTODY_SOURCE_BRANCH_ID` | `br-polished-tooth-b6ke4bjm` |
| `AGENCY_P2_CUSTODY_SOURCE_ENDPOINT_ID` | `ep-bold-pond-b6r2oaid` |
| `AGENCY_P2_CUSTODY_SOURCE_DB_HOST` | `ep-bold-pond-b6r2oaid.c-2.sa-east-1.aws.neon.tech` |
| `AGENCY_P2_CUSTODY_SOURCE_LEASE_EXPIRES_AT` | `2026-12-03T00:00:00Z` |
| `AGENCY_P2_CUSTODY_RESTORE_BRANCH_ID` | `br-quiet-dust-b6udb4oq` |
| `AGENCY_P2_CUSTODY_RESTORE_ENDPOINT_ID` | `ep-frosty-star-b601os19` |
| `AGENCY_P2_CUSTODY_RESTORE_DB_HOST` | `ep-frosty-star-b601os19.c-2.sa-east-1.aws.neon.tech` |
| `AGENCY_P2_CUSTODY_RESTORE_LEASE_EXPIRES_AT` | `2026-12-03T00:00:00Z` |
| `AGENCY_P2_RUNTIME_BRANCH_ID` | `br-delicate-hat-b6ge4zrf` |
| `AGENCY_P2_RUNTIME_ENDPOINT_ID` | `ep-gentle-sunset-b62sb1h5` |

Required secrets:
- Backup: `AGENCY_P2_NEON_METADATA_TOKEN`, `AGENCY_BACKUP_DATABASE_URL`, `AGENCY_BACKUP_RECIPIENT_PUBLIC_KEY`, `AGENCY_B2_WRITE_KEY`
- Readback: `AGENCY_B2_READ_KEY`
- Restore: `AGENCY_P2_NEON_METADATA_TOKEN`, `AGENCY_RESTORE_DATABASE_URL`, `AGENCY_BACKUP_DECRYPTION_KEY`, `AGENCY_B2_RESTORE_KEY`

The two database URLs must use the new source/restore hosts above, their exact database/user pairs, and TLS parameters shown by the executor. The newly created Neon logins currently have no password; passwords must be provisioned and stored directly in the corresponding GitHub Environment secrets. Do not paste passwords into commits, workflow logs, or this document.

Existing B2 bucket variables and the three independently named key pairs must be read back in their respective environments. Prior synthetic key-scope tests are not evidence of a live B2 upload/readback.

## Legacy restore branch hold

Do not delete `br-solitary-thunder-b6so48xo` yet. Its endpoint `ep-weathered-bread-b63z2akl` is still the legacy target hard-coded by `agency-external-backup.py`; that contract expects database `agenciador_restore_db` and login `agenciador_restore_login`. The current GitHub connector cannot reveal a secret's plaintext, so the actual `AGENCY_RESTORE_DATABASE_URL` hostname has not been independently read back. The old branch remains preserved until the new environment secret is verified against the new restore host and the protected P2 restore completes.

## Current decision

- Source schema/fixture/read-only backup contract: PASS
- Empty remote restore target: PASS
- Live B2 upload/readback: NOT RUN
- Remote PostgreSQL 19 restore: NOT RUN
- Remote branch/endpoint cleanup: PENDING LEASE EXPIRY
- Legacy branch deletion: BLOCKED until `AGENCY_RESTORE_DATABASE_URL` is confirmed migrated
- Production and PR #12: HOLD
