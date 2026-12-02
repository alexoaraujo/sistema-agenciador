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

The runtime branch remains separate from source and restore. It is still bound to `AGENCY-P2-Runtime-Preflight` and must not be deleted until its protected runtime probe and zero-residue verification complete.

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

Protected runtime probe [46792287677](https://github.com/alexoaraujo/sistema-agenciador/actions/runs/46792287677/job/143168344903) on main SHA `141f8c7f2985d7a9993c5d9919c4f7f4943441c5` explicitly logged lease `2026-12-03T00:00:00Z` and passed `PASS_P2_METADATA_AND_URL_CONTRACT` and `PASS_P2_DIRECT_TLS_PG19_RUNTIME_RLS_MANIFEST_READ_ONLY`. The runtime workflow and Python probe blobs match current protected main. This is current-lease evidence, not a fresh run on the PR SHA. On 2026-12-02 a separate Neon readback confirmed the same isolated endpoint, PostgreSQL 19, ten FORCE RLS tables, seven migration rows, zero business/identity/audit rows visible to the database owner, and a restricted runtime login with SET membership and zero direct DML table privileges. Current GitHub Environment protection and variable readback remains unavailable; do not delete the branch before dependent configuration is retired or replaced.

## Legacy restore branch cleanup — complete

The previous restore branch `br-solitary-thunder-b6so48xo` and endpoint `ep-weathered-bread-b63z2akl` were deleted after the successful P2 restore proved the configured restore URL was bound to the new restore endpoint. Post-delete Neon readback returned not found for both the branch and endpoint. The legacy external-backup workflow is absent from protected `main`; the PR branch also marks its legacy workflow entry point retired.

## PR #12 and release boundary

PR #12 remains open and draft, targeting `feat/p0-domain-foundation`. Its protected workflow file and binding contract match the corresponding main copies. The custody executor was aligned to the corrected main version after review found that the PR copy used the wrong RLS principal for restored fingerprint comparison and omitted backup-login ACL checks.

The live custody run is evidence for protected `main`, not a live run of the PR head. The latest reconciled PR head now has six successful GitHub Actions workflows and a successful Vercel Preview check. The PR protected runtime probe and Auth0 E2E were skipped and are not attestations. Human review and the exact-revision runtime/cleanup gates remain before integration.

Production remains HOLD. No Production schema or data was changed by the custody run. The B2 backup object remains under its Compliance retention.
