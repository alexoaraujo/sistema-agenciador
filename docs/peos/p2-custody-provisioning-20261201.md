# P2 independent custody provisioning — live evidence and cleanup state

Last reconciled: 2026-12-02  
Repository: `alexoaraujo/sistema-agenciador`  
Neon project: `shiny-waterfall-35503890`  
Production parent: `br-muddy-sound-b6kuslay`  
Region: `sa-east-1`

## Live Neon disposable branches

| Purpose | Branch ID | Endpoint ID | Host | Branch state | Compute state | Lease expiry (UTC) |
|---|---|---|---|---|---|---|
| Source | `br-polished-tooth-b6ke4bjm` | `ep-bold-pond-b6r2oaid` | `ep-bold-pond-b6r2oaid.c-2.sa-east-1.aws.neon.tech` | ready | idle, enabled | `2026-12-03T00:00:00Z` |
| Restore | `br-quiet-dust-b6udb4oq` | `ep-frosty-star-b601os19` | `ep-frosty-star-b601os19.c-2.sa-east-1.aws.neon.tech` | ready | idle, enabled | `2026-12-03T00:00:00Z` |
| Runtime | `br-delicate-hat-b6ge4zrf` | `ep-gentle-sunset-b62sb1h5` | `ep-gentle-sunset-b62sb1h5.c-2.sa-east-1.aws.neon.tech` | ready | idle, enabled | `2026-12-03T00:00:00Z` |

All three branches are non-default, unprotected direct children of Production. Their endpoints are read-write and unpooled (`pooler_enabled=false`). The compute state was idle at metadata readback; this is not the same as a disabled endpoint. The source and restore endpoints were recently active during the custody run. No child branches were listed beneath these three branches.

The runtime branch remains separate from source and restore and is also the exclusive database target for the branch-scoped P2 Preview E2E. Its protected runtime probe and real Auth0/CRUD E2E have passed; preserve it until the lease expires at `2026-12-03T00:00:00Z` and the scheduled post-expiry readback confirms branch/endpoint absence.

## Source and restore database state

Migration source commit:

`8a7947fc7b40fe62a3191d4c67e1306a8061f7ae`

The source guard passed for PostgreSQL 19, migrations 0001–0007, ten agency tables, RLS/FORCE RLS, ownership, SELECT-only backup login, and the synthetic fixture. The commission ledger netted to zero.

The restore target was initially empty and isolated in database `agenciador_restore_db`, using login `agenciador_restore_login` and SET-only role membership for the restore operation. It has now received the remote restore. The successful restore guard verified the restored data fingerprint, migration ledger, RLS/FORCE RLS, ACL, append-only triggers, and delivery-evidence constraints.

## Successful independent B2 custody run

Workflow: [Agency P2 independent B2 custody and remote restore](https://github.com/alexoaraujo/sistema-agenciador/actions/runs/46830445452)  
Run ID: `46830445452`  
Executor branch/SHA: `main` / `e35921a3e2ac7428782d26ecdae96d78b0e335f3`  
Completion: `success`

| Job | Result |
|---|---|
| dispatch-authorization | PASS |
| preflight | PASS |
| backup | PASS |
| readback | PASS |
| restore | PASS |

Backup object:
- Bucket: `sistema-agenciador-backups`
- Key: `sistema-agenciador/backups/p2/e35921a3e2ac7428782d26ecdae96d78b0e335f3/46830445452-1/agency.tar.age`
- Version: `4_z559262fbf4512aaeaa280611_f112e45bc3713cca0_d20261202_m071244_c005_v0501052_t0019_u01796195564455`
- Ciphertext SHA-256: `a0fab0f8aad7fbcef218296d8ac6d482a79b8085306e8ab05890bff71367171e`
- Retention requested: 30 days
- Readback: independent key, matching SHA-256, COMPLIANCE retention verified
- Restore: PostgreSQL 19 remote restore and matching source/restore fingerprint PASS

The workflow used distinct B2 write, readback, and restore credentials. The database URL values remain masked in GitHub logs; the successful executor validated their actual host, database, login, `sslmode=verify-full`, and `channel_binding=require` bindings against the live Neon metadata.

## Dependency and cleanup decision

The current protected custody workflow still references the source and restore branch IDs, endpoint IDs, lease timestamps, and their corresponding database URL secrets. Those dependencies were exercised successfully by run 46830445452. Deleting either branch before lease expiry or before replacing the corresponding variables and secrets would break the current workflow. Preserve both until automatic lease expiry at `2026-12-03T00:00:00Z`; then perform read-only verification that the branches and endpoints have disappeared.

Protected runtime probe [46792287677](https://github.com/alexoaraujo/sistema-agenciador/actions/runs/46792287677/job/143168344903) on main SHA `141f8c7f2985d7a9993c5d9919c4f7f4943441c5` passed dispatch authorization and the protected-probe job for the exact current lease `2026-12-03T00:00:00Z`. The runtime workflow, probe script, and handoff blobs match current protected main SHA `e35921a3e2ac7428782d26ecdae96d78b0e335f3`. The Environment gate was satisfied for the run. The branch now has one owner identity, seven migration rows, zero active business rows, two archived companies/drivers/vehicles/loads, two cancelled freights, and 34 audit events after the real P2 Preview E2E.

## Legacy restore branch cleanup — complete

The previous restore branch `br-solitary-thunder-b6so48xo` and endpoint `ep-weathered-bread-b63z2akl` were deleted after the successful P2 restore proved the configured restore URL was bound to the new restore endpoint. Post-delete Neon readback returned not found for both the branch and endpoint. The legacy external-backup workflow is absent from protected `main`; the PR branch also marks its legacy workflow entry point retired.

## PR #12 and release boundary

PR #12 is open and unmerged, targeting `feat/p0-domain-foundation`. At audit baseline SHA `6fa56f92e174b2365b0aaca01f3b535176794eb9`, the PR had eight changed files, six successful GitHub Actions workflows, and a successful Vercel Preview check. Its protected runtime probe and Auth0 scope-only E2E were skipped for the pull-request event and are not attestations. The custody executor was aligned to the corrected main version after review found that the PR copy used the wrong RLS principal for restored fingerprint comparison and omitted backup-login ACL checks.

The live custody run is evidence for protected `main`, not a live run of the PR head. The repository has one maintainer and no independent reviewer; the `SINGLE_MAINTAINER` exception and responsibility declaration are documented separately. The exception does not permit self-approval, automatic merge, or bypass of branch/environment protections. The three Neon leases expire at `2026-12-03T00:00:00Z`; the scheduled read-only cleanup verification is at `2026-12-03T00:07:00Z`. Keep PR #12 in HOLD until the updated audit commit's six workflows, security scan, and Vercel status pass, and until post-expiry absence of branches/endpoints and residual Preview configuration is confirmed.

Production remains HOLD. No Production schema or data was changed by the custody run. The B2 backup object remains under its Compliance retention.


## Exclusive P2 Preview — real Auth0 and CRUD evidence

Preview branch: `feat/p0-domain-foundation`  
Approved commit: `4e71bbb44b3cea7fc03c472f9ef5101fe063e416`  
Deployment: `dpl_8xwJ2ZWmjibTgvtBx6gREjvLNdjd` (`READY`)  
Stable alias: `sistema-agenciador-git-feat-p0-domain-foundation-aoa4.vercel.app`

The Vercel project has no custom-environment quota. Instead, the exact branch has Preview-only variables scoped to its Git branch. `DATABASE_URL` and `AGENCY_DB_HOST` bind to the direct Neon P2 endpoint; `AGENCY_OPERATIONAL_*` pins the feature flag, branch, endpoint, host, exact commit SHA, and lease expiry. The database URL is intentionally omitted from documentation and uses `agenciador_runtime_login`, `sslmode=verify-full`, and `channel_binding=require`.

Real Auth0 E2E [run 46845685043](https://github.com/alexoaraujo/sistema-agenciador/actions/runs/46845685043) passed:
- Auth0 credentials validated after Environment approval; exact Preview alias/SHA and Vercel Trusted Sources attested
- Anonymous 401, temporary non-owner 403, configured owner 200
- Real HTTP create/read/update and archive/cancel for companies, drivers, vehicles, loads, and freights against Neon PostgreSQL 19 schema 0007
- Logout 401 and natural session expiry 401
- Temporary Auth0 non-owner deleted and absence verified

Post-run Neon readback: one owner identity, seven migrations, zero active test companies/drivers/vehicles/loads/freights, two archived companies, two archived drivers, two archived vehicles, two archived loads, two cancelled freights, and 34 audit events. Archived/cancelled records and audit history remain on the disposable P2 branch until its lease expires; no Production data was touched.


## Single-maintainer release exception

The sole repository maintainer is `alexoaraujo`; no second collaborator is available. The exception is recorded in `docs/peos/single-maintainer-release-policy.md`. It substitutes a documented maintainer responsibility decision for an unavailable independent reviewer, but it does not claim an independent approval or authorize a bypass. PR #12 remains unmerged until all technical gates and the scheduled post-expiry Neon/Vercel readback pass.


## Post-correction PEOS readback

Hardening SHA `f36065a3213b596e0d198e9c85f7ef3c73b6f1c9` passed all six GitHub Actions workflows and Vercel Preview. The audit report `docs/peos/p2-pr12-audit-20261202.md` records each run. The PR remains open and unmerged.

The source, restore and runtime branches/endpoints were still present at the pre-expiry readback, with all leases set to `2026-12-03T00:00:00Z`. The read-only cleanup automation runs at `2026-12-03T00:07:00Z`. No manual deletion is authorized before expiry; no cleanup PASS is claimed until the automation confirms absence.
