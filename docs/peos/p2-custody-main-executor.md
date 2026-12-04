# P2 independent custody executor — main-only dispatch

## Current status — 2026-12-04

The executor extension for migration 0008 is being reviewed on branch
`infra/p2-custody-migration-0008-20261204`. It is not merged. The real B2 upload,
independent readback and remote PostgreSQL 19 restore have not yet run.

This is an infrastructure-only change. It does not merge PR #38 or PR #12,
change the Neon Production branch, deploy Production, or modify application
runtime credentials.

## Migration source contract

The exact candidate migration source is PR #38 head commit:

`935418a955b480126b80fc4d0b66b684bb00dcc0`

The custody executor pins all eight migrations and their SHA-256 values:

| Version | SHA-256 |
|---|---|
| 0001 | `1667fd31ba9bbb1a556c52a7892e99f25cd7f9503df9566471dcfc385bc1ef25` |
| 0002 | `a1be30ccda5361cdf133d500272c7458490a224a495152ea0ca7b7378d04d6c9` |
| 0003 | `6b727f05e00b1ab5334016ef4ceb43a64686f1b04482ca6143f1e599c2a58d43` |
| 0004 | `677a9436cd6d83568d822d52004e24582d2a98b2e3209f7309039aff66b9a8b0` |
| 0005 | `4e788b862cc4b0ad8f5a9a5c319403df9983c6139bf78aad324072fd951624b2` |
| 0006 | `6cfc6c020c424744437c575ed26e23f43042c2d4d1f84ed05288d33cd8451563` |
| 0007 | `467abce310102540782b84a72a2d78f3c2566da31def033126b61af28abb9766` |
| 0008 | `523d9f20a2c8920dceab6962732f883e4bc3e4f4d9da99f3e009c8f123f64e27` |

Migration 0008 adds the validated `freights_commission_ceiling` constraint,
replaces the owner-only `create_freight` and `update_freight` routines with
commission ceiling enforcement, and updates `migration_history_matches` to
require eight migration records.

The executor now checks:
- exactly eight migration records, the exact eight hashes, and one source commit;
- the validated commission ceiling constraint;
- both freight functions' signatures, owner, SECURITY DEFINER setting,
  fixed search path, runtime EXECUTE grant and commission-ceiling predicate;
- the eight-version migration history verifier;
- the same conditions on the source and the restored database.

The source and restore contracts continue to require PostgreSQL 19, ten tables,
41 permissive policies, RLS/FORCE RLS, append-only financial and audit controls,
the zero-balance synthetic fixture, and least-privilege roles.

## Current disposable Neon bindings

Project: `shiny-waterfall-35503890`  
Production parent: `br-muddy-sound-b6kuslay`  
Region: `sa-east-1`

| Purpose | Branch | Endpoint | Direct host | Database | Lease expiry (UTC) |
|---|---|---|---|---|---|
| Source, migrations 0001–0008 | `br-quiet-poetry-b6ydgmlg` | `ep-square-block-b6vqctxz` | `ep-square-block-b6vqctxz.c-2.sa-east-1.aws.neon.tech` | `agenciador_db` | `2026-12-05T12:00:00Z` |
| Restore target | `br-spring-dream-b6p598li` | `ep-empty-block-b6vnowui` | `ep-empty-block-b6vnowui.c-2.sa-east-1.aws.neon.tech` | `agenciador_restore_db` | `2026-12-05T12:00:00Z` |
| Runtime isolation reference | `br-proud-haze-b6k6j8ba` | `ep-rough-darkness-b6waroa9` | `ep-rough-darkness-b6waroa9.c-2.sa-east-1.aws.neon.tech` | reference only | `2026-12-05T12:00:00Z` |

All three branches are distinct, non-default, unprotected disposable branches
under the Production parent. Their endpoints are direct, read-write, unpooled
and active/idle as expected. The runtime branch is used only as a distinct-ID
reference by this custody executor; it is not a backup or restore connection.

The source branch was freshly provisioned from Production and populated from
the pinned migration source commit. Direct PostgreSQL 19 readback as
`agenciador_backup_login` returned PASS for:
- eight migration records, exact hashes, and the single pinned source commit;
- ten RLS/FORCE RLS tables owned by `agenciador_owner`;
- ten SELECT-only backup policies and the 41-policy baseline;
- validated commission ceiling constraint;
- both commission-ceiling freight functions and the eight-version history verifier;
- no SUPERUSER, BYPASSRLS, CREATEROLE, CREATEDB, REPLICATION or INHERIT on
  the backup login;
- synthetic fixture present and commission ledger balance zero.

The restore database was created empty on PostgreSQL 19. Its
`agenciador_owner`, `agenciador_migrator`, `agenciador_runtime` and
`agenciador_audit_reader` roles are NOLOGIN. The restore login can SET ROLE
to the backup and owner roles but has no elevated attributes. Public CONNECT is
revoked. The actual B2 restore remains pending.

Production was read back and remains unchanged: PostgreSQL 19, no `agency`
schema, and no application roles.

## Required GitHub Environment configuration

Do not put plaintext passwords, B2 keys, AGE identities or database URLs in
repository files, workflow inputs, commits or logs. Configure values directly
in the three existing protected GitHub Environments. The workflow compares
the exact Neon branch, endpoint, host and lease metadata before using them.

### AGENCY-Backup-Custody

Variables:
- `AGENCY_P2_CUSTODY_MIGRATION_SOURCE_SHA=935418a955b480126b80fc4d0b66b684bb00dcc0`
- `AGENCY_P2_CUSTODY_SOURCE_BRANCH_ID=br-quiet-poetry-b6ydgmlg`
- `AGENCY_P2_CUSTODY_SOURCE_ENDPOINT_ID=ep-square-block-b6vqctxz`
- `AGENCY_P2_CUSTODY_SOURCE_DB_HOST=ep-square-block-b6vqctxz.c-2.sa-east-1.aws.neon.tech`
- `AGENCY_P2_CUSTODY_SOURCE_LEASE_EXPIRES_AT=2026-12-05T12:00:00Z`
- `AGENCY_P2_CUSTODY_RESTORE_BRANCH_ID=br-spring-dream-b6p598li`
- `AGENCY_P2_CUSTODY_RESTORE_ENDPOINT_ID=ep-empty-block-b6vnowui`
- `AGENCY_P2_CUSTODY_RESTORE_DB_HOST=ep-empty-block-b6vnowui.c-2.sa-east-1.aws.neon.tech`
- `AGENCY_P2_CUSTODY_RESTORE_LEASE_EXPIRES_AT=2026-12-05T12:00:00Z`
- `AGENCY_P2_RUNTIME_BRANCH_ID=br-proud-haze-b6k6j8ba`
- `AGENCY_P2_RUNTIME_ENDPOINT_ID=ep-rough-darkness-b6waroa9`
- `AGENCY_B2_WRITE_KEY_ID`, `AGENCY_B2_BUCKET=sistema-agenciador-backups`
- `AGENCY_B2_BUCKET_ID=559262fbf4512aaeaa280611`
- `AGENCY_B2_PREFIX=sistema-agenciador/backups/`
- `AGENCY_B2_REGION=us-east-005`
- `AGENCY_B2_ENDPOINT=https://s3.us-east-005.backblazeb2.com`
- `AGENCY_B2_RETENTION_DAYS=30`

Secrets:
- `AGENCY_P2_NEON_METADATA_TOKEN`
- `AGENCY_BACKUP_DATABASE_URL` — direct source host, database
  `agenciador_db`, login `agenciador_backup_login`
- `AGENCY_BACKUP_RECIPIENT_PUBLIC_KEY`
- `AGENCY_B2_WRITE_KEY`

### AGENCY-B2-Readback

Variables:
- `AGENCY_B2_READ_KEY_ID` (different from the writer)
- The same bucket, bucket ID, prefix, region and endpoint values above.

Secret:
- `AGENCY_B2_READ_KEY`

### AGENCY-Restore-Validation

Variables:
- Repeat the source, restore, migration and runtime-isolation variables above.
- `AGENCY_B2_RESTORE_KEY_ID` (different from both writer and readback IDs).
- The same bucket, bucket ID, prefix, region and endpoint values above.

Secrets:
- `AGENCY_P2_NEON_METADATA_TOKEN`
- `AGENCY_RESTORE_DATABASE_URL` — direct restore host, database
  `agenciador_restore_db`, login `agenciador_restore_login`
- `AGENCY_BACKUP_DECRYPTION_KEY`
- `AGENCY_B2_RESTORE_KEY`

Both database URL secrets must use the direct, unpooled endpoint and the exact
query parameters `sslmode=verify-full&channel_binding=require`. Do not use
pooler hosts or weaker TLS modes. Do not rotate Neon role passwords unless the
corresponding database URL secret can be updated in the same controlled action.

## B2 application-key scope and retention

Bucket: `sistema-agenciador-backups`  
Prefix: `sistema-agenciador/backups/`  
Region: `us-east-005`  
Object Lock: Compliance mode, 30 days for new versions.

The three B2 application keys must be distinct and restricted to this bucket
and prefix:
- Writer: `listBuckets`, `readBucketRetentions`, `writeFiles`,
  `writeFileRetentions`.
- Readback reader: `listBuckets`, `readBucketRetentions`, `readFiles`,
  `readFileRetentions`.
- Restore reader: the same read-only capabilities as the readback reader,
  with a different key ID and secret.

The executor checks the key scopes, bucket privacy, Object Lock configuration,
object version, Compliance retention and independent key IDs. The encrypted
backup object remains in B2 under Compliance retention; do not attempt to
delete it during Neon cleanup.

## Dispatch procedure

1. Review and merge this infrastructure-only executor PR first; do not merge
   PR #38 as part of this step.
2. Read back the three Environment protections, reviewer requirements,
   variable names/values and secret names. Never print secret values.
3. Update the source/restore/runtime bindings above in the matching
   Environments and verify both direct database URL secrets.
4. Confirm all three B2 key IDs are distinct and their scopes match this
   document.
5. Dispatch **Agency P2 independent B2 custody and remote restore** from
   protected `main`, with `approved_sha` equal to the exact current main SHA
   and `migration_source_sha` equal to
   `935418a955b480126b80fc4d0b66b684bb00dcc0`.
6. Leave the manual approvals on `AGENCY-Backup-Custody`,
   `AGENCY-B2-Readback` and `AGENCY-Restore-Validation` to the maintainer.
7. Require encrypted upload, independent versioned readback, SHA-256
   fingerprint match, Compliance retention, PostgreSQL 19 restore, data
   fingerprint equality, all eight migration hashes, RLS/ACL/commission
   ceiling checks, and temporary-file cleanup.

The workflow is `workflow_dispatch` only on `refs/heads/main`. It does not
run on push or pull request and does not deploy Production.

## Explicit holds

- Do not merge PR #38 or PR #12 as part of this infrastructure change.
- Do not change the Neon Production branch or deploy Vercel Production.
- Do not delete source, restore or runtime branches/endpoints before the B2
  readback and remote restore have passed and evidence is recorded.
- After successful restore, verify no Environment secret still references
  these disposable hosts before revoking leases or deleting branches/endpoints.
- Keep the B2 Compliance-locked backup object intact.
- Keep PR #38 and Production on HOLD until real B2 upload, independent
  readback, PostgreSQL 19 restore, fingerprints and zero-residue evidence pass.
