# PEOS — controlled chain reconciliation (2026-12-04)

Status: DRAFT / NOT ELIGIBLE FOR MERGE OR PRODUCTION.

## Immutable inputs and current reconciliation

- Main after exclusive PR39 integration: 37beece2b529beb785243276de115eba96369768.
- PR39 infrastructure merge: 37beece2b529beb785243276de115eba96369768.
- PR38 pre-reconciliation head: fea8f1e4ebf11810c957dc64e8f34a887112e7e7.
- PR32 operational candidate preserved at its original head; its earlier protected E2E evidence remains bound only to that exact prior candidate, not to PR38.
- PR27 audit source: ff68606e8073cfad7d579274c547e35dfcf12410; 6/6 CI on its own head.
- PR27 audit base: e61dabab341df8857d4389fee8165b1356b03475.

## Reconciliation policy

The PR38 candidate is advanced as a two-parent reconciliation commit with the original PR38 head and the new protected main. Six non-conflicting PR39 executor/admission paths are carried forward byte-for-byte from main. The runtime workflow preserves PR32's evolved migration-manifest checks and workflow conditions while adding only the reviewed PR38 allowlist entry, exact refs/pull/38/merge SHA verification, and main-ancestry attestation. The Neon concurrency workflow and combined Auth0 executor are carried from post-PR39 main. No migration SQL, lockfiles, runtime business modules, or Production settings are changed by this reconciliation.

PR12 and PR31 are not merged; their prior comparisons remain audit observations, not substitutes for full PR38 validation. PR36 remains superseded by integrated PR37. PR4's four exclusive legacy administrative/bootstrap files remain excluded pending separate dependency review. No PRs are closed automatically.

## Required gates before any PR38 integration

- Fresh full CI on the new PR38 head, including actionlint, foundation, database/migration manifest checks, security, backup/restore and concurrency tests.
- Exact new Vercel Preview deployment and branch alias verified against the new head.
- New independent disposable Neon source/restore branches and endpoints, TLS verify-full and channel_binding=require.
- Separate protected Environment credentials and current lease, not reused from PR32.
- Protected admission and actual Auth0 E2E on PR38: anonymous 401, non-owner 403, owner 200 across all five APIs, audit, rollback, logout and expiry.
- New B2 backup/readback/restore evidence and zero-residue cleanup.

No Production deployment, secret write, lease revocation, operational PR merge, or PR closure is authorized by this reconciliation. Existing historical backup evidence is not proof of current post-E2E custody.
