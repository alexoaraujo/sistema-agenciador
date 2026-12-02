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
- Protected runtime probe [46792287677](https://github.com/alexoaraujo/sistema-agenciador/actions/runs/46792287677/job/143168344903) on main SHA `141f8c7f2985d7a9993c5d9919c4f7f4943441c5` explicitly logged lease `2026-12-03T00:00:00Z` and passed `PASS_P2_METADATA_AND_URL_CONTRACT` and `PASS_P2_DIRECT_TLS_PG19_RUNTIME_RLS_MANIFEST_READ_ONLY`. The runtime workflow and Python probe blobs match current protected main. This is current-lease evidence, not a fresh run on the PR SHA. On 2026-12-02 a separate Neon readback confirmed the same isolated endpoint, PostgreSQL 19, ten FORCE RLS tables, seven migration rows, zero business/identity/audit rows visible to the database owner, and a restricted runtime login with SET membership and zero direct DML table privileges. Current GitHub Environment protection and variable readback remains unavailable; do not delete the branch before dependent configuration is retired or replaced.
- The six PR workflows and Vercel Preview check passed on the earlier 8-file diff; the reconciled 7-file diff requires new CI. Complete human review and the exact-revision runtime probe/zero-residue gates; keep PR #12 in draft until those are complete.

No Production promotion, operational module release, or PR #2 merge is authorized by this work. Production remains HOLD.
