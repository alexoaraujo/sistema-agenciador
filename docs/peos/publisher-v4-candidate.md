# PEOS Publisher V4 — isolated validation candidate

## Candidate identity

- Pull request: [#96](https://github.com/alexoaraujo/sistema-agenciador/pull/96) — OPEN / DRAFT / NOT MERGED.
- Base branch and SHA: `development` / `3c1f47ec6e1572733f89cda550f44db18b77d26b`.
- Candidate branch: `audit/peos-publisher-v4-pg19-20261210`.
- Last fully validated executable baseline: `eeb3f79ed71b1a587f66335172174983907f55f8`.
- Package seed archive SHA-256: `48e91b2b72aac1e6fd441b0392239e3863d2d5cbda25fabc5a14ce8f63514c08`.
- Corrective patches: `.github/peos-publisher-v4-fixups.patch` and `.github/peos-publisher-v4-concurrency-fence.patch`.
- Runtime target: Node.js 26 and PostgreSQL 19.

The original seed-time notes are superseded by the exact-head CI evidence recorded here and the live PR Checks tab. The PR remains Draft; no merge or Production admission is authorized.

## Exact-head CI baseline

On executable baseline `eeb3f79ed71b1a587f66335172174983907f55f8`, all nine required workflows completed successfully:

1. [PEOS Publisher PostgreSQL 19](https://github.com/alexoaraujo/sistema-agenciador/actions/runs/48652730652) — Node.js 26.13.1, 222/222 tests, PostgreSQL 19.0 role bootstrap, schema install, grants, journal, and independent-connection exclusive-slot validation.
2. [Foundation CI](https://github.com/alexoaraujo/sistema-agenciador/actions/runs/48652730658) — PASS. Legacy Auth0/Neon E2E jobs remain SKIPPED and are not counted as PASS.
3. [P0 financial concurrency and recovery](https://github.com/alexoaraujo/sistema-agenciador/actions/runs/48652730772) — PASS on disposable PostgreSQL 19. Includes CRUD, RLS, audit, failed-write rollback, receipts/reversals/idempotency, independent sessions, append-only guards, and independent-cluster logical restore.
4. [Agency custody vulnerability audit](https://github.com/alexoaraujo/sistema-agenciador/actions/runs/48652730628) — PASS. Patched AWS CLI image and age/age-keygen/actionlint Go binaries passed Trivy HIGH/CRITICAL scans.
5. [Agency backup contract](https://github.com/alexoaraujo/sistema-agenciador/actions/runs/48652730621) — PASS. Contract/self-tests only; no live B2 write or restore.
6. [Agency P2 custody offline selftest](https://github.com/alexoaraujo/sistema-agenciador/actions/runs/48652730632) — PASS. Offline/synthetic only.
7. [Agency Neon concurrency preflight](https://github.com/alexoaraujo/sistema-agenciador/actions/runs/48652730609) — PASS. Preflight only; not a live Neon mutation or lease attestation.
8. [Agency P2 direct runtime preflight](https://github.com/alexoaraujo/sistema-agenciador/actions/runs/48652730591) — PASS. Preflight only; not a live protected runtime Probe.
9. [Workflow Lint](https://github.com/alexoaraujo/sistema-agenciador/actions/runs/48652730600) — PASS.

A follow-up commit fixes the audit log's literal newline formatting and adds this candidate report to the path filters for the Publisher PostgreSQL 19 and custody offline self-test workflows. Those changes intentionally cause the full validation set to run again. The live PR Checks tab is authoritative for the newest exact-head results.

## PostgreSQL 19 concurrency correction

The first real PostgreSQL 19 attempt returned `[0,3]`: one racing request was rejected and the winner received fence `3`. The test incorrectly required the winner's fence to equal `1`, despite the fence being monotonic and earlier smoke fixtures having consumed lower values.

The corrective patch now requires exactly one positive fence and one zero, and verifies exactly one `RESERVED` row for the run. The subsequent PostgreSQL 19 workflow passed on the exact executable baseline.

## AWS CLI supply-chain remediation

The original pinned AWS CLI image had four HIGH findings. The candidate now pins the Amazon-published base image by immutable digest and applies the Amazon Linux 2023 security updates before use.

- Immutable base: `amazon/aws-cli@sha256:79f6b42c51f4a3666db5f387a68c997e68910d2f1224183381cf6f39e947bbb9`.
- glibc: `2.34-231.amzn2023.0.8`.
- glibc-common: `2.34-231.amzn2023.0.8`.
- glibc-minimal-langpack: `2.34-231.amzn2023.0.8`.
- libyaml: `0.2.5-5.amzn2023.0.3`.
- Patched image: `peos-aws-cli:2.43.6-al2023-20261209`.
- Trivy HIGH/CRITICAL scan: PASS.
- Go binary scans for `age`, `age-keygen`, and `actionlint`: PASS.

The audit output now emits the resolved immutable digest on its own line for unambiguous evidence.

## Vercel Hobby limitation and safe fallback

The Vercel API rejected the native environment-scoped Deployment Sources policy for both linked projects with `403 pro_plan_required`; that feature requires Pro or Enterprise.

The candidate `vercel.json` contains these Git deployment rules:

- `**: false` — all branch patterns disabled for deployments using this candidate configuration.
- `audit/peos-publisher-v4-pg19-20261210: false`.
- `development: false`.
- `main: false`.

The previous report incorrectly stated that `main` was explicitly enabled. It is explicitly disabled in this candidate file. This is a branch-versioned candidate safeguard, not a global project policy. It does not disable CLI or REST API deployments.

Readback for the validated candidate SHA returned zero deployment records in both linked Vercel projects. The `main` and `preview` branch files and project-level settings were not changed. Existing Production protection and domains were preserved. No Preview or Production deployment was triggered.

The current `main` and `preview` configurations still require separately authorized version-controlled corrections before claiming a global Preview Git-deployment guard. Production remains HOLD.

## Live operational gates — not attested by this PR

- B2: this PR's backup-contract and custody tests are synthetic/offline. No live B2 write, independent readback, Compliance retention verification, or restore was run on this candidate head. Historical B2 restore evidence remains historical and is not a fresh attestation.
- Neon: the PR's concurrency and runtime jobs are preflights only. No live Neon branch mutation, lease extension, schema migration, or remote restore was run on this candidate head. The protected executor requires fresh metadata and at least 90 minutes of remaining lease on separate, non-default, unprotected source and restore branches.
- Auth0: no live Auth0 E2E was run by this candidate. The legacy E2E jobs remain SKIPPED/HOLD.
- Independent review: no review submissions or review comments were present at the audit readback. Automated checks do not replace independent human review.
- Operational admission: HOLD.
- Production: HOLD.

The preserved historical restore workflow is dispatch-only and must not be run until its protected GitHub Environment bindings point to newly verified, active, isolated Neon source/restore resources with valid leases. Its historical B2 object reference does not authorize a new live restore by itself.

## Safety boundary

No merge, Production deployment, live Auth0 test, Neon lease extension, destructive SQL, B2 object write, secret change, ruleset change, or permanent-branch update is authorized by this candidate. Keep PR #96 Draft until the independent review and separately authorized live operational gates are complete.
