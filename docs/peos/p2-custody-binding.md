# P2 independent custody binding — verified execution / HOLD

This PR carries the offline source/restore/runtime binding contract, its regression tests, the protected custody workflow/executor copy, and retirement of the legacy backup workflow. The live custody run was executed separately from protected `main`; it is not a live execution of the PR head.

The protected main workflow completed successfully on `e35921a3e2ac7428782d26ecdae96d78b0e335f3` in run [46830445452](https://github.com/alexoaraujo/sistema-agenciador/actions/runs/46830445452). The PR executor has now been aligned with the corrected main implementation for the restore fingerprint principal and the backup-login ACL guard. On the latest reconciled PR head, all six GitHub Actions workflows and the Vercel Preview check passed. The PR runtime protected-probe and Auth0 E2E jobs were skipped because this is an infrastructure-only pull request; those skips are not attestations.

## Isolation contract

Source and restore are separate disposable, non-default, unprotected direct children of Production. They must have purpose-specific names, exact project/branch/endpoint/host bindings, read-write direct computes without a pooler, and 90–1440 minutes remaining on their leases at admission. Production and legacy branch/endpoint identifiers are rejected. The runtime branch is separate and is not repurposed for custody.

The protected executor retrieves authenticated Neon metadata for source and restore, validates the actual branch and endpoint bindings, pins the approved migration source SHA, and requires PostgreSQL URLs with exactly `sslmode=verify-full` and `channel_binding=require`. The runtime branch is separately checked by the protected runtime workflow.

## Verified live evidence

Run 46830445452 completed dispatch authorization, preflight, encrypted B2 backup, independent readback, and remote PostgreSQL 19 restore successfully.

- B2 upload returned a versioned encrypted object.
- Independent readback used a different B2 key and verified the ciphertext SHA-256 and COMPLIANCE retention.
- Restore used a third B2 key and a separate AGE decryption identity.
- The restored ten-table fingerprint matched the source manifest.
- The restore guard passed the migration ledger, RLS/FORCE RLS, ACL, append-only, and delivery-evidence checks.
- Source and restore URLs were validated against their exact Neon hosts, database names, login roles, TLS verification, and channel-binding requirements.
- Local temporary toolchain and restore files were removed.
- The source, restore, and runtime branches remained separate; Production was not used as a database target.

The retired legacy restore branch `br-solitary-thunder-b6so48xo` and endpoint `ep-weathered-bread-b63z2akl` were subsequently deleted after the successful P2 restore proved that the protected restore URL used the new restore host. A post-delete readback returned not found for both resources.

## Remaining gates

- Source and restore branches are still referenced by the current protected custody workflow and its Environment variables/secrets. Keep them until their leases expire at `2026-12-03T00:00:00Z`, or until a replacement lease and matching URL/variable configuration has been validated. Do not delete them early.
- Protected runtime probe [46792287677](https://github.com/alexoaraujo/sistema-agenciador/actions/runs/46792287677/job/143168344903) on `main` SHA `141f8c7f2985d7a9993c5d9919c4f7f4943441c5` passed dispatch authorization and the protected-probe job. It logged the exact current lease `2026-12-03T00:00:00Z` and passed `PASS_P2_METADATA_AND_URL_CONTRACT` plus `PASS_P2_DIRECT_TLS_PG19_RUNTIME_RLS_MANIFEST_READ_ONLY`. The runtime workflow, probe script, and toolchain handoff blobs are identical on current protected `main` SHA `e35921a3e2ac7428782d26ecdae96d78b0e335f3`; this is code-equivalent current-main evidence, although the run's recorded head SHA is `141f8c7`. The Environment gate was satisfied for that run. After owner identity provisioning and the real Preview E2E, Neon readback shows one owner identity, seven migration rows, zero active companies/drivers/vehicles/loads/freights, two archived companies/drivers/vehicles/loads, two cancelled freights, and 34 audit events. Preserve the branch until lease expiry and the scheduled post-expiry readback.
- At audit baseline SHA `6fa56f92e174b2365b0aaca01f3b535176794eb9`, PR #12 had an 8-file diff, six successful GitHub Actions workflows, and a successful Vercel Preview status. The three PR-scope skips (dispatch authorization, protected probe, and Auth0 scope-only E2E) are expected for a pull-request event and are not reported as passes. The real P2 Preview E2E is independently attested by run `46845685043`; the main protected runtime probe is code-equivalent to current main as described above.
- The repository is maintained solely by `alexoaraujo`. The independent-review requirement is therefore handled by the documented `SINGLE_MAINTAINER` exception: no self-approval, no fabricated reviewer, no automatic merge, and no ruleset bypass. The maintainer's responsibility declaration and the 11-file automated audit are recorded in `docs/peos/single-maintainer-release-policy.md` and `docs/peos/p2-pr12-audit-20261202.md`.
- The three Neon leases expire at `2026-12-03T00:00:00Z`. The scheduled read-only verification at `2026-12-03T00:07:00Z` must confirm branch/endpoint absence and report residual Preview variables. Until then, preserve the resources and keep integration in HOLD.

No Production promotion, operational module release, or PR #2 merge is authorized by this work. Production remains HOLD.


## Exclusive P2 Preview — real Auth0 and five-resource HTTP E2E (2026-12-02)

The Preview deployment for branch `feat/p0-domain-foundation` was bound only to the disposable P2 runtime branch. The project does not have a Vercel custom-environment quota, so isolation is enforced with Preview-only variables scoped to this exact Git branch and a unique Neon branch/endpoint.

- Preview alias: `https://sistema-agenciador-git-feat-p0-domain-foundation-aoa4.vercel.app`
- Deployment: `dpl_8xwJ2ZWmjibTgvtBx6gREjvLNdjd` (`READY`), commit `4e71bbb44b3cea7fc03c472f9ef5101fe063e416`
- Neon project/branch/endpoint: `shiny-waterfall-35503890` / `br-delicate-hat-b6ge4zrf` / `ep-gentle-sunset-b62sb1h5`
- Database/login: `agenciador_db` / `agenciador_runtime_login`
- Direct host: `ep-gentle-sunset-b62sb1h5.c-2.sa-east-1.aws.neon.tech`
- Lease: `2026-12-03T00:00:00Z`
- Vercel variables were Preview-only and branch-scoped: `DATABASE_URL`, `AGENCY_DB_HOST`, `AGENCY_OPERATIONAL_API_ENABLED`, `AGENCY_OPERATIONAL_BRANCH_ID`, `AGENCY_OPERATIONAL_ENDPOINT_ID`, `AGENCY_OPERATIONAL_DB_HOST`, `AGENCY_OPERATIONAL_APPROVED_SHA`, and `AGENCY_OPERATIONAL_LEASE_EXPIRES_AT`. The connection value is not recorded here; it uses `agenciador_runtime_login`, direct TLS `verify-full`, and `channel_binding=require`.

Real E2E run: [46845685043](https://github.com/alexoaraujo/sistema-agenciador/actions/runs/46845685043). The Environment credential validation, exact Preview SHA/alias attestation, GitHub OIDC Trusted Sources, real Auth0 login/callback, anonymous 401, non-owner 403, owner 200, five-resource create/read/update/cancel/archive operations, logout 401, and natural 60-second session expiry all passed. The temporary Auth0 non-owner was deleted and verified absent.

The E2E fixtures were archived/cancelled rather than physically deleted, preserving the append-only business/audit history on the disposable branch. Post-run Neon readback confirmed zero active business fixtures, two archived rows per company/driver/vehicle/load resource, two cancelled freights, one owner identity, seven migration rows, and 34 audit events. These retained records will disappear with the leased disposable branch; Production was not used or changed.


## Single-maintainer admission rule

The project has no second collaborator. The maintainer exception is documented, but it does not convert an automated audit into an independent human review. It permits a technically eligible decision only after exact-SHA CI, security, custody, lease-cleanup, and evidence gates pass. No self-approval, fake reviewer, automatic merge, or Production bypass is permitted.


## Post-correction verification

Hardening SHA `f36065a3213b596e0d198e9c85f7ef3c73b6f1c9`: all six workflows passed (runs `46851552901`, `46851552926`, `46851552937`, `46851552881`, `46851553065`, `46851553054`) and Vercel Preview reached READY. The audit report contains the exact run links and results. The PR is open, mergeable, and unmerged.

At that historical checkpoint, the three Neon leases were active until `2026-12-03T00:00:00Z`. See the post-expiry readback below for the superseding state. The single-maintainer exception is documented; it is not an independent review or a bypass.

## Post-expiry readback — 2026-12-03

This section supersedes earlier pre-expiry status statements; historical attestations are retained unchanged.

- Read-only Neon project inventory (`shiny-waterfall-35503890`) confirmed the absence from active branch and endpoint listings of all three expired P2 pairs: source `br-polished-tooth-b6ke4bjm` / `ep-bold-pond-b6r2oaid`; restore `br-quiet-dust-b6udb4oq` / `ep-frosty-star-b601os19`; runtime `br-delicate-hat-b6ge4zrf` / `ep-gentle-sunset-b62sb1h5`. Four unrelated branches and four endpoints remain. This is active inventory evidence, not an assertion of irreversible deletion or credential revocation.
- Lease cutoff: `2026-12-03T00:00:00Z`. No new disposable resources were provisioned during this readback.
- Vercel Preview branch `feat/p0-domain-foundation`: six operational variables and two branch-scoped connection overrides remained configured after expiry. `AGENCY_OPERATIONAL_API_ENABLED` was changed from `true` to `false` and verified by readback. The seven other entries were preserved pending dependency reconciliation; sensitive URL values were not decrypted. No Production variables or deployments were changed. An environment edit does not update previously built deployments.
- Static inspection of `lib/operational-binding.mjs` at feature SHA `4e71bbb44b3cea7fc03c472f9ef5101fe063e416` confirmed explicit fail-closed expiry, exact SHA and host checks, Preview-only scope, and direct TLS/channel binding constraints. Post-expiry HTTP behavior has not been freshly tested.
- Historical B2 run [46830445452](https://github.com/alexoaraujo/sistema-agenciador/actions/runs/46830445452): all five jobs succeeded; upload, independent COMPLIANCE readback and restore logged matching fingerprint `a0fab0f8aad7fbcef218296d8ac6d482a79b8085306e8ab05890bff71367171e`. Remote PostgreSQL 19 restore verified data, RLS, ACL, ledger and delivery evidence. This is historical log evidence, not a fresh B2 object-retention query.
- Protected runtime [46944167581](https://github.com/alexoaraujo/sistema-agenciador/actions/runs/46944167581) and advisory-lock [46944217963](https://github.com/alexoaraujo/sistema-agenciador/actions/runs/46944217963) succeeded for candidate merge SHA `7a12350da79a469b8c61c15ff20d5473b079f8de` before expiry. The advisory-lock probe is not the financial concurrency gate. The six PR workflows passed at historical head `e61dabab341df8857d4389fee8165b1356b03475`; any subsequent commit requires new exact-head CI.
- PR #12 targets `feat/p0-domain-foundation` at base SHA `4e71bbb44b3cea7fc03c472f9ef5101fe063e416`, not main. Do not retarget or merge automatically. Main was observed at `7cb34bd525d086048d9400c6a664688f583e28b1` after PR #30.

**Admission:** TECHNICAL_HOLD. Remaining gates include GitHub Environment metadata and secret-binding reconciliation, residual Preview configuration and existing deployment verification, fresh CI on the updated head, current B2 retention readback if required by the release decision, and explicit maintainer authorization. No merge, Production promotion, or Production database change is authorized by this evidence.
