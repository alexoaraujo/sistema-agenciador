# P2 independent custody binding — verified execution / HOLD

This PR carries the offline source/restore/runtime binding contract, its regression tests, the protected custody workflow/executor copy, and retirement of the legacy backup workflow. The live custody run was executed separately from protected `main`; it is not a live execution of the PR head.

The protected main workflow completed successfully on `e35921a3e2ac7428782d26ecdae96d78b0e335f3` in run [46830445452](https://github.com/alexoaraujo/sistema-agenciador/actions/runs/46830445452). The PR executor has now been aligned with the corrected main implementation for the restore fingerprint principal and the backup-login ACL guard. On head `cac205d580c4db79f248209b67798db273229863`, all six PR workflows and the Vercel Preview check passed. The PR runtime protected-probe and Auth0 E2E jobs were skipped because this is an infrastructure-only pull request; those skips are not attestations.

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
- The runtime branch `br-delicate-hat-b6ge4zrf` and endpoint `ep-gentle-sunset-b62sb1h5` remain dedicated to `AGENCY-P2-Runtime-Preflight`. Historical protected probe run `46756584496` passed, but it used the previous lease expiry `2026-12-01T23:32:30Z`. The PR-head runtime workflow run skipped the protected probe; neither is a current-lease attestation. Preserve this branch until a fresh protected probe for the `2026-12-03T00:00:00Z` lease and subsequent zero-residue verification complete.
- The six PR workflows and Vercel Preview check pass on the reconciled 8-file diff. Complete human review and the fresh current-lease runtime probe/zero-residue gates; keep PR #12 in draft until those are complete.

No Production promotion, operational module release, or PR #2 merge is authorized by this work. Production remains HOLD.
