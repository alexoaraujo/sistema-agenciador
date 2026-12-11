# PEOS Publisher V4 — migration 0009 reconciliation candidate

## Candidate identity

- Status: CANDIDATE / DRAFT / NOT MERGED / PRODUCTION HOLD.
- Branch: `audit/peos-reconcile-publisher-v4-0009-20261210`.
- PR base: `development` at `3c1f47ec6e1572733f89cda550f44db18b77d26b`.
- Integrated source: PR #95 head `1e7f5357e4584309e638ef74ff0784fb5d0ce9d6` (merge-base with development confirmed; 205 commits ahead at readback).
- Migration provenance source: PR #92, head `dcb3049edaf765b8f4282771135790547dcf24d2`, chain-origin SHA `1d7af21ad116ff8e833f243cc9c0273abde832a2`.
- Publisher V4 source: PR #96, branch `audit/peos-publisher-v4-pg19-20261210`, head `ad699540f5f5ff4bc132e386f6b24351558f2a07`.
- Runtime target: Node.js 26 and PostgreSQL 19.

This branch is a reconciliation candidate. It does not merge or close PRs #92, #95, or #96. Independent review and separate operational admission remain required.

## Integrated migration and custody decisions

- Preserve migrations 0001–0008 unchanged and add migration 0009 with exact digest `f9d7fe8b485c9f993a6553bfd1eb70d63d177f6766e6659e90f3931a977bb682`.
- Require nine exact migration versions, consistent hashes, and a single valid `source_commit` throughout the migration history.
- Retain the atomic 0008 → 0009 upgrade executor and its fail-closed checks. It emits SQL only; this PR does not apply it to a persistent database.
- Preserve the #95 AWS CLI remediation: build and scan the patched image, seal the archive manifest to the image ID and GitHub run context, transfer it as a short-lived workflow artifact, and load it on a fresh runner with `--pull=never`.
- The #95 exact-image handoff supersedes the standalone Dockerfile approach from #96. The unused `Dockerfile.aws-cli` is intentionally not copied into this branch.
- The two P2 custody workflows share concurrency group `agency-p2-custody` with `cancel-in-progress: false`, serializing operations against shared Neon resources.

## Publisher V4 package and validation

- Seed archive SHA-256: `48e91b2b72aac1e6fd441b0392239e3863d2d5cbda25fabc5a14ce8f63514c08`.
- The archive is stored as eight ordered Base64 parts under `.github/peos-publisher-v4-transfer/`.
- The workflow reassembles and verifies the exact archive, extracts it, applies the three checked-in corrective patches, and verifies the package `SHA256SUMS`.
- The concurrency fence patch accepts one positive monotonic fence and one zero result; it does not assume the winning fence must equal one.
- Node 26 tests and a disposable PostgreSQL 19 service validate roles, journal behavior, and independent-connection concurrency.
- The workflow uploads the extracted `peos-publisher-v4/` source tree as `peos-publisher-v4-source-${sha}` for seven days so an independent reviewer can inspect the exact tested source. The archive itself remains opaque in the Git diff; absence of the source artifact is a review blocker, not a PASS.

## Static review corrections added after source extraction

- `preview-publisher.mjs` now forwards the exact `authorizationDigest` into the durable `reserve_attempt` call; a regression test asserts the one-use digest reaches the journal.
- `postgres-role-adapters.mjs` now selects all scope and authorization columns that its runtime-view mapper validates, and rejects a row whose key differs from the requested key.
- `authorization-verifier.mjs` now fails closed when the clock returns NaN, infinity, a negative/non-integer value, a non-number, or throws. New tests cover authorization verification, registration, and revocation.
- `.github/peos-publisher-v4-reconciliation.patch` applies these changes after the seed fixups and concurrency-fence patches, then verifies all entries in `SHA256SUMS`.
- Local Node.js 22.16.0 regression run: 225/225 tests passed; patch application and package SHA256 manifest verification passed. This is not a substitute for the integrated Node 26 / PostgreSQL 19 rerun now triggered by this patch.
## Evidence carried forward — not fresh operational admission

- PR #95 head `1e7f5357e4584309e638ef74ff0784fb5d0ce9d6`: 14 workflows completed successfully; job readback showed 16 successful and 23 skipped jobs. The Backup Contract, custody vulnerability audit, and P0 financial recovery jobs passed, including the AWS image handoff.
- The skipped jobs include protected Probe and live Auth0 E2E stages. They remain SKIPPED/HOLD and are not counted as PASS.
- PR #92 head `dcb3049edaf765b8f4282771135790547dcf24d2` had three failures caused by the older vulnerable AWS CLI image path. The #95 handoff and patched image passed in its exact-head runs.
- PR #96 documents a prior PostgreSQL 19 baseline with 222/222 Node tests and disposable PostgreSQL 19 role, journal, and concurrency validation. Those results are source evidence, not a substitute for running this new integrated branch.
- No independent human review has been recorded for the source PRs at the time of this reconciliation.

## Vercel build containment

- `development` and `main` remain Git-deployment-disabled in the repository configuration.
- `preview` remains enabled so the existing exact-SHA Preview guard can run.
- The #95, #96, and this reconciliation branch are each explicitly Git-deployment-disabled.
- There is no `**: false` wildcard. The shared ignore-build helper still fails closed for unknown P2 branches and non-approved SHAs.
- These repository-versioned rules do not change global Vercel project settings and do not authorize a deployment.

## Historical restore and operational gates

- Historical Neon source/restore branch and endpoint IDs previously referenced by the Publisher V4 custody profile returned 404. Do not reuse those IDs or dispatch a restore with stale bindings.
- The preserved B2 restore workflow remains manual. It requires fresh readback of isolated source/restore resources, valid leases, and independent approval before any dispatch.
- No live Neon mutation, lease extension, migration, or remote restore is performed by this PR.
- No live B2 write, independent readback, retention verification, or restore is performed by this PR.
- No live Auth0 E2E or user creation is performed by this PR.

## Explicit safety boundary

- No merge, Production deployment, live workflow dispatch, Neon mutation, B2 write, Auth0 mutation, secret update, Environment update, ruleset change, or permanent-branch update is authorized by this candidate.
- Keep this PR Draft until the integrated exact-head CI passes, the extracted Publisher V4 source artifact is reviewed, all changed code receives independent review, and separately authorized operational gates are completed.
- Production remains HOLD.