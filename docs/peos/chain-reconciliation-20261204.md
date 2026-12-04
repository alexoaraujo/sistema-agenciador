# PEOS — controlled chain reconciliation (2026-12-04)

Status: DRAFT / NOT ELIGIBLE FOR MERGE OR PRODUCTION.

## Immutable inputs

- Protected main: 13e76d5ca15e63cf41bfd8391f1f6c93ed253a0f (PR37 callback correction and Chromium regression).
- Operational candidate PR32: d8e67aad4cf2327f85bd79bc9b4cc0aa36da6878; protected E2E 47277227945 PASS on this exact head, not on this reconciliation.
- Audit PR27: ff68606e8073cfad7d579274c547e35dfcf12410; 6/6 CI on its own head, resolved catalog review.
- PR27 audit base: e61dabab341df8857d4389fee8165b1356b03475.

## Reconciliation policy

Preserve the exact tested PR32 source tree as the base. Overlay the seven canonical combined E2E executor blobs from protected main byte-for-byte, including diagnostic redaction and per-hop Chromium interception. Apply 19 PR27 hardening blobs only after confirming that the PR32 version equals the PR27 original base (or the file is absent in both). Keep the newer PR32 runtime workflow and validator rather than reverting them to PR27. The PR32 runtime workflow retains the stricter migration manifest check. No migration SQL or lockfiles modified by this reconciliation.

PR12: eight of ten changed blobs already match PR32; the two differing runtime/candidate files are newer PR32 variants. PR31: six of eight blobs match PR32; two workflow differences reflect combined admission. PR36: competing callback implementation, failed Chromium contract, superseded by integrated PR37. PR1: old foundation, no direct merge. PR4: legacy bootstrap, 17/24 blobs already match PR32, three evolved, four unique legacy administrative files remain excluded pending dependency review. Do not close or merge these PRs automatically.

## Validation gates

Fresh full CI and review of this exact new head are mandatory. The existing protected executor is bound to PR32 and its exact Preview; do not reuse that admission for this new candidate. A separately reviewed, allowlisted dispatch contract and a new isolated Preview/E2E may be necessary. No Production changes, environment edits, lease removal, or new live credentials. Preserve original PR heads and post-E2E evidence. Historical B2 custody is not a backup of current post-E2E state. PR32 runtime lease remains separate and unchanged.

## Selected PR27 paths

- .env.example
- .github/workflows/agency-backup-contract.yml
- .github/workflows/domain-ci.yml
- .gitignore
- README.md
- db/validation/p2-readonly-catalog.sql
- docs/peos/agency-b2-environments.md
- docs/peos/auditoria-integral-20261202.md
- lib/database-binding.mjs
- lib/operational-binding.mjs
- lib/operational-guard.mjs
- lib/owner-db.ts
- next.config.ts
- scripts/admin/agency-b2-environments.sh
- src/domain.mjs
- test/database-binding.test.mjs
- test/domain.test.mjs
- test/operational-guard.test.mjs
- tests/e2e/auth0-neon-e2e.mjs

## Canonical main executor paths

- .github/workflows/agency-p2-combined-e2e.yml
- scripts/e2e/combined-admission.mjs
- scripts/e2e/combined-browser.mjs
- scripts/e2e/combined-callback-chromium.mjs
- scripts/e2e/combined-callback.mjs
- scripts/e2e/combined-cleanup.mjs
- scripts/e2e/combined-diagnostics.mjs
