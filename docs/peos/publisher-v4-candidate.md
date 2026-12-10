# PEOS Publisher V4 — isolated validation candidate

## Candidate identity

- Pull request: [#96](https://github.com/alexoaraujo/sistema-agenciador/pull/96) — OPEN / DRAFT / NOT MERGED.
- Base branch and SHA: `development` / `3c1f47ec6e1572733f89cda550f44db18b77d26b`.
- Candidate branch: `audit/peos-publisher-v4-pg19-20261210`.
- Most recent fully validated exact-head baseline before the shared-serialization follow-up: `444c0d3a464a48d2f0c0466efd3c4c40f38f7e24`.
- Package seed archive SHA-256: `48e91b2b72aac1e6fd441b0392239e3863d2d5cbda25fabc5a14ce8f63514c08`.
- Corrective patches: `.github/peos-publisher-v4-fixups.patch` and `.github/peos-publisher-v4-concurrency-fence.patch`.
- Runtime target: Node.js 26 and PostgreSQL 19.

The original seed-time notes are superseded by the exact-head CI evidence recorded here and the live PR Checks tab. The PR remains Draft; no merge or Production admission is authorized.

## Exact-head CI baseline

All nine required workflows completed successfully on `444c0d3a464a48d2f0c0466efd3c4c40f38f7e24`:

1. [PEOS Publisher PostgreSQL 19](https://github.com/alexoaraujo/sistema-agenciador/actions/runs/48655736958) — Node.js 26.13.1, 222/222 tests, PostgreSQL 19.0 role bootstrap, schema install, grants, journal, and independent-connection exclusive-slot validation.
2. [Foundation CI](https://github.com/alexoaraujo/sistema-agenciador/actions/runs/48655736970) — PASS. Legacy Auth0/Neon E2E jobs remain SKIPPED and are not counted as PASS.
3. [P0 financial concurrency and recovery](https://github.com/alexoaraujo/sistema-agenciador/actions/runs/48655736950) — PASS on disposable PostgreSQL 19. Includes CRUD, RLS, audit, failed-write rollback, receipts/reversals/idempotency, independent sessions, append-only guards, and independent-cluster logical restore.
4. [Agency custody vulnerability audit](https://github.com/alexoaraujo/sistema-agenciador/actions/runs/48655736990) — PASS. Patched AWS CLI image and age/age-keygen/actionlint Go binaries passed Trivy HIGH/CRITICAL scans.
5. [Agency backup contract](https://github.com/alexoaraujo/sistema-agenciador/actions/runs/48655737017) — PASS. Contract/self-tests only; no live B2 write or restore.
6. [Agency P2 custody offline selftest](https://github.com/alexoaraujo/sistema-agenciador/actions/runs/48655737027) — PASS. Offline/synthetic only.
7. [Agency Neon concurrency preflight](https://github.com/alexoaraujo/sistema-agenciador/actions/runs/48655736961) — PASS. Preflight only; not a live Neon mutation or lease attestation.
8. [Agency P2 direct runtime preflight](https://github.com/alexoaraujo/sistema-agenciador/actions/runs/48655736939) — PASS. Preflight only; not a live protected runtime Probe.
9. [Workflow Lint](https://github.com/alexoaraujo/sistema-agenciador/actions/runs/48655737255) — PASS.

The audit log formatting correction was validated on this baseline: the immutable AWS CLI base digest and patched image ID are emitted on separate lines. The current follow-up changes the shared concurrency group for the two custody workflows; the live PR Checks tab is authoritative for its newest exact-head results.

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

## Vercel Hobby limitation and safe fallback

The Vercel API rejected the native environment-scoped Deployment Sources policy for both linked projects with `403 pro_plan_required`; that feature requires Pro or Enterprise.

The candidate `vercel.json` now contains narrowly scoped Git deployment rules:

- `audit/peos-publisher-v4-pg19-20261210: false` — block this audit candidate's automatic Git deployment.
- `development: false`.
- `main: false`.
- `preview: true` — preserve the permanent Preview branch's ability to reach the Ignored Build Step.

There is deliberately no `**: false` wildcard. The previous wildcard would also have disabled the permanent `preview` branch and made the exact-SHA Preview guard unreachable. The test now asserts that the candidate branch is disabled, `development` and `main` remain disabled, `preview` remains enabled, and no wildcard disable rule exists.

The `ignore-build-step.sh` helper is shared by both linked projects and first requires `VERCEL_ENV=preview`, `VERCEL_TARGET_ENV=preview`, GitHub provider, repository ID `1475209225`, and the exact repository owner/slug. For the principal project (`prj_3vdcS8oG8Hp0UGdbFt6fgWbbeiEP`), it preserves the existing Preview build policy. For the P2 project (`prj_I7D83LpNZQRk3i2ljbeiCFNqTCkx`), it additionally requires the permanent `preview` branch or the separately approved legacy branch and an exact approved commit SHA. Unknown projects, missing identity values, non-Preview targets, and mismatched P2 SHAs fail closed. This is a branch-versioned candidate safeguard, not a global project policy; it does not disable CLI or REST API deployments.

Readback for the validated candidate SHA returned zero deployment records in both linked Vercel projects. The `main` and `preview` branch files and project-level settings were not changed. Existing Production protection and domains were preserved. No Preview or Production deployment was triggered.

The separate #93/#94 branch-policy candidates still require their own review and explicit integration decision before claiming a global Preview build guard. Production remains HOLD.

## Shared custody/restore serialization

The two manual workflows can use the same protected Neon restore target:

- `.github/workflows/agency-p2-custody.yml`
- `.github/workflows/agency-p2-preserved-restore.yml`

They now share the repository-level concurrency group `agency-p2-custody` with `cancel-in-progress: false`. This serializes the complete workflows and prevents a fresh backup/restore and a preserved-backup restore from running concurrently against the same configured Neon source/restore resources.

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