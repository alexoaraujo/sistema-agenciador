# P2 independent custody executor — main-only dispatch

This is an infrastructure-only change. It does not merge PR #12, add operational modules, change Neon Production, deploy Production, or alter application runtime credentials.

## Purpose

Publish the separately reviewed P2 backup/readback/restore executor on the protected default branch so its workflow_dispatch can run from refs/heads/main. The feature branch PR #12 remains independent and in DRAFT.

Files added:
- .github/workflows/agency-p2-custody.yml
- scripts/validation/agency-p2-custody.py
- scripts/validation/agency_p2_custody_binding.py
- scripts/validation/agency_p2_custody_binding_test.py

The existing .github/workflows/agency-p2-runtime.yml is updated only to permit this infrastructure-only PR through its scope gate and to run the offline contract tests.

## Current disposable Neon bindings

Project: shiny-waterfall-35503890  
Production parent: br-muddy-sound-b6kuslay  
Region: sa-east-1

| Purpose | Branch | Endpoint | Database | Lease expiry (UTC) |
|---|---|---|---|---|
| Source | br-polished-tooth-b6ke4bjm | ep-bold-pond-b6r2oaid | agenciador_db | 2026-12-03T00:00:00Z |
| Restore | br-quiet-dust-b6udb4oq | ep-frosty-star-b601os19 | agenciador_restore_db | 2026-12-03T00:00:00Z |

Both endpoints are direct, read-write, unpooled and active. The restore database owner is agenciador_db_owner; the connection login is agenciador_restore_login. The source connection login is agenciador_backup_login.

The separate runtime-isolation reference currently reads branch br-delicate-hat-b6ge4zrf and endpoint ep-gentle-sunset-b62sb1h5, lease expiry 2026-12-03T00:00:00Z. It is used only as a distinct-ID reference by this executor, not as a database connection. Refresh this reference in the GitHub Environment before dispatch if its lease has expired. Do not substitute any branch or endpoint in the legacy denylist.

The protected runtime probe uses a separate GitHub Environment, `AGENCY-P2-Runtime-Preflight`. Its variables must independently match the current runtime-isolation binding: `AGENCY_P2_BRANCH_ID=br-delicate-hat-b6ge4zrf`, `AGENCY_P2_ENDPOINT_ID=ep-gentle-sunset-b62sb1h5`, `AGENCY_P2_DB_HOST=ep-gentle-sunset-b62sb1h5.c-2.sa-east-1.aws.neon.tech`, and `AGENCY_P2_LEASE_EXPIRES_AT=2026-12-03T00:00:00Z`. Keep the existing runtime URL and metadata-token secrets in that Environment; verify names and protection before dispatch. Updating Neon TTL does not update GitHub Environment variables automatically.

The source and restore leases must each have at least 90 minutes remaining when the workflow runs. Re-provision distinct branches/endpoints if they expire; do not reuse the legacy restore branch.

On 2026-12-02, the source, restore and runtime-isolation branch leases were aligned to 2026-12-03T00:00:00Z. Update the matching GitHub Environment lease variables to this exact timestamp before dispatch; the executor compares the configured expiry with Neon metadata.

## Required GitHub Environment configuration

Do not put plaintext passwords, B2 keys, AGE identities or database URLs in the repository, workflow inputs, commits or logs. Add them directly to the three existing protected GitHub Environments.

### AGENCY-Backup-Custody

Variables:
- AGENCY_P2_CUSTODY_MIGRATION_SOURCE_SHA=8a7947fc7b40fe62a3191d4c67e1306a8061f7ae
- AGENCY_P2_CUSTODY_SOURCE_BRANCH_ID=br-polished-tooth-b6ke4bjm
- AGENCY_P2_CUSTODY_SOURCE_ENDPOINT_ID=ep-bold-pond-b6r2oaid
- AGENCY_P2_CUSTODY_SOURCE_DB_HOST=ep-bold-pond-b6r2oaid.c-2.sa-east-1.aws.neon.tech
- AGENCY_P2_CUSTODY_SOURCE_LEASE_EXPIRES_AT=2026-12-03T00:00:00Z
- AGENCY_P2_CUSTODY_RESTORE_BRANCH_ID=br-quiet-dust-b6udb4oq
- AGENCY_P2_CUSTODY_RESTORE_ENDPOINT_ID=ep-frosty-star-b601os19
- AGENCY_P2_CUSTODY_RESTORE_DB_HOST=ep-frosty-star-b601os19.c-2.sa-east-1.aws.neon.tech
- AGENCY_P2_CUSTODY_RESTORE_LEASE_EXPIRES_AT=2026-12-03T00:00:00Z
- AGENCY_P2_RUNTIME_BRANCH_ID=br-delicate-hat-b6ge4zrf
- AGENCY_P2_RUNTIME_ENDPOINT_ID=ep-gentle-sunset-b62sb1h5
- AGENCY_B2_WRITE_KEY_ID (B2 write application-key ID)
- AGENCY_B2_BUCKET=sistema-agenciador-backups
- AGENCY_B2_BUCKET_ID=559262fbf4512aaeaa280611
- AGENCY_B2_PREFIX=sistema-agenciador/backups/
- AGENCY_B2_REGION=us-east-005
- AGENCY_B2_ENDPOINT=https://s3.us-east-005.backblazeb2.com
- AGENCY_B2_RETENTION_DAYS (explicitly choose 1–90 days before dispatch)

Secrets:
- AGENCY_P2_NEON_METADATA_TOKEN
- AGENCY_BACKUP_DATABASE_URL (source host, agenciador_db, agenciador_backup_login)
- AGENCY_BACKUP_RECIPIENT_PUBLIC_KEY (AGE public recipient)
- AGENCY_B2_WRITE_KEY (write key value)

### AGENCY-B2-Readback

Variables:
- AGENCY_B2_READ_KEY_ID (independent read application-key ID)
- AGENCY_B2_BUCKET
- AGENCY_B2_BUCKET_ID
- AGENCY_B2_PREFIX
- AGENCY_B2_REGION
- AGENCY_B2_ENDPOINT

Secret:
- AGENCY_B2_READ_KEY (independent read key value)

### AGENCY-Restore-Validation

Variables:
- Repeat the source/restore branch, endpoint, host, lease, migration and runtime-isolation variables listed under AGENCY-Backup-Custody.
- AGENCY_B2_RESTORE_KEY_ID (a third, distinct read-only application-key ID)
- AGENCY_B2_BUCKET
- AGENCY_B2_BUCKET_ID
- AGENCY_B2_PREFIX
- AGENCY_B2_REGION
- AGENCY_B2_ENDPOINT

Secrets:
- AGENCY_P2_NEON_METADATA_TOKEN
- AGENCY_RESTORE_DATABASE_URL (restore host, agenciador_restore_db, agenciador_restore_login)
- AGENCY_BACKUP_DECRYPTION_KEY (AGE private identity)
- AGENCY_B2_RESTORE_KEY (third, distinct read-only key value)

The source and restore Neon login roles were read back as password-authenticated but without configured passwords. Provision passwords in Neon and store the matching URLs in their corresponding GitHub Environment secrets before dispatch. Never rotate a password unless the matching secret can be updated in the same controlled operation.

## B2 application-key scope

All three B2 keys must be restricted to bucket sistema-agenciador-backups and prefix sistema-agenciador/backups/.

- Writer: listBuckets, readBucketRetentions, writeFiles, writeFileRetentions.
- Readback reader: listBuckets, readBucketRetentions, readFiles, readFileRetentions.
- Restore reader: same read-only capabilities as the readback reader, but a different key ID and secret.

The executor verifies that the three key IDs differ. It also checks the bucket's Object Lock configuration and the returned object version's Compliance retention. Do not dispatch until the actual B2 key metadata readback matches these scopes.

## Dispatch procedure after this PR is reviewed and merged

1. Confirm all required GitHub Environment variables/secrets exist and the protected Environment policies are still valid.
2. Confirm the two Neon disposable leases have at least 90 minutes remaining and that the runtime-isolation reference is current.
3. Confirm the three B2 application keys are independent and have the scopes above.
4. Open Actions → Agency P2 independent B2 custody and remote restore on main.
5. Set approved_sha to the exact current main commit containing this workflow.
6. Set migration_source_sha to 8a7947fc7b40fe62a3191d4c67e1306a8061f7ae.
7. Dispatch only after the environment reviewers approve the protected jobs.

The workflow has no push, pull-request, schedule, or Production deployment trigger. It requires workflow_dispatch on refs/heads/main, an exact approved main SHA, and the exact migration source SHA. It uploads only the audited PG19/AGE toolchain artifact; the encrypted database backup remains in the private B2 bucket.

## Explicit holds

- Do not merge PR #12 as part of this infrastructure PR.
- Do not change the Neon Production branch or any production database.
- Do not delete br-solitary-thunder-b6so48xo or ep-weathered-bread-b63z2akl until the live AGENCY_RESTORE_DATABASE_URL secret has been confirmed to use the new restore host and the P2 restore passes.
- Do not delete P2 source/restore resources before the remote restore and its evidence are complete. Afterward, confirm lease expiry and read back absence of both branches/endpoints.
- The B2 backup object remains subject to its Compliance retention; do not attempt to delete it as part of disposable Neon cleanup.
- PR #12 and Production remain on HOLD pending real B2 upload, independent readback, PostgreSQL 19 restore, fingerprints and zero-residue evidence.
