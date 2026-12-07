# B2 Environments — read-only operating reference

> **Status: legacy provisioning is retired.** The previous helper contained historical Neon endpoint values and Environment protection settings that no longer represent the current P2 custody lease. Its `--apply` mode is intentionally blocked. Do not restore it or copy historical endpoint/key identifiers into GitHub.

## Current scope

The three dedicated GitHub Environments are:

- `AGENCY-Backup-Custody`
- `AGENCY-B2-Readback`
- `AGENCY-Restore-Validation`

The bucket is `sistema-agenciador-backups`, with prefix `sistema-agenciador/backups/`, region `us-east-005`, and S3 endpoint `https://s3.us-east-005.backblazeb2.com`.

Object Lock Compliance retention was confirmed as 30 days for new object versions. Retention is immutable for the configured period and must not be shortened or bypassed.

## Credential boundaries

Use separate, least-privilege Application Keys:

| Environment | Purpose | Credential boundary |
|---|---|---|
| `AGENCY-Backup-Custody` | Create encrypted backup versions | Write-only key, recipient public key and isolated source database URL |
| `AGENCY-B2-Readback` | Independently read and fingerprint backup versions | Read-only key restricted to the dedicated bucket/prefix |
| `AGENCY-Restore-Validation` | Read and restore a selected backup into a disposable PostgreSQL 19 target | Separate read-only key, decryption key and isolated restore URL |

Do not grant delete, lifecycle administration, retention bypass or unrelated bucket access. Never reuse a key between write, readback and restore.

The authoritative secret names and values are the current GitHub Environment readbacks, not this historical document. Never paste secret values into chat, source files, logs or CI artifacts.

## Database connection contract

All custody database URLs must be Direct/Unpooled and enforce:

- PostgreSQL 19.
- The dedicated least-privilege login for the operation.
- Exact host, database and role binding.
- `sslmode=verify-full`.
- `channel_binding=require`.

The old source and restore hosts formerly listed in this document have been removed because their leases and endpoint identities are historical. Do not infer a current Neon endpoint from a prior run or from a branch name.

## Safe helper usage

The helper is now deliberately read-only:

```bash
bash scripts/admin/agency-b2-environments.sh --self-test
bash scripts/admin/agency-b2-environments.sh --plan
```

`--apply` returns `BLOCKED_LEGACY_HELPER_APPLY_DISABLED`. The script performs no GitHub, Neon, B2, secret, variable or Environment writes. The CI contract verifies this fail-closed behavior.

Any future provisioning helper must first consume a fresh, approved readback of the current Environment protections, Application Key capabilities, bucket retention and Neon lease metadata. It must not silently overwrite existing secrets or change Production.

## Restore boundary

The backup contract requires encrypted upload, independent readback, fingerprint verification and restoration in an isolated PostgreSQL 19 environment. A successful synthetic restore is not a Production disaster-recovery attestation. Do not restore into the Production branch or deploy a Production candidate from this workflow.

## Release controls

- Keep Production in HOLD.
- Do not merge a PR solely because its Preview is READY or CI is green.
- Do not revoke credentials, delete branches or endpoints before checking connection dependencies and lease expiry.
- Preserve human approval and exact-SHA PEOS evidence for every protected execution.
