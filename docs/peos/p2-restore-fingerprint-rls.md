# P2 restore fingerprint and RLS contract

## Root cause

Run `46792755529`, restore job `143225102057`, reached the remote PostgreSQL 19 restore and failed at `RESTORED_DATA_FINGERPRINT_MISMATCH`.

The source manifest is computed while connected as `agenciador_backup_login`. That role has the explicit `backup_snapshot_read` SELECT policy on all ten `agency` tables. The restore validator previously computed the destination fingerprint after `SET ROLE agenciador_owner`.

That is not an equivalent RLS context: `agenciador_owner` has no SELECT policy on `agency.audit_events`, while the backup role does. With FORCE ROW LEVEL SECURITY enabled, the owner-context fingerprint omits audit rows even though `pg_restore` restored them. This is a verifier-context mismatch, not evidence of lost backup data.

Independent readback on source `br-polished-tooth-b6ke4bjm` and restore `br-quiet-dust-b6udb4oq` confirmed identical row counts and SHA-256 row digests for all ten tables, including `audit_events`, and identical seven-row migration history.

## Corrected execution contract

- Keep `pg_restore` running as `agenciador_owner`; do not weaken the restore ownership or ACL checks.
- Compute the post-restore data fingerprint under `agenciador_backup_login`, matching the exact principal used to create the source manifest.
- Require `agenciador_restore_login` to have explicit SET-only membership in `agenciador_backup_login` on the disposable restore branch.
- Keep `agenciador_backup_login` NOINHERIT, non-superuser, non-BYPASSRLS, without CREATEROLE/CREATEDB/replication, with SELECT-only table privileges and SELECT-only sequence privilege.
- Continue running `restore_guard` under `agenciador_owner`; its RLS, ACL, migration-ledger, delivery-evidence, trigger, and role checks remain mandatory.
- Fail closed before restore if the SET membership is missing.

Provision the disposable restore branch using an administrative database session:

```sql
GRANT agenciador_backup_login TO agenciador_restore_login;
```

This is a SET-only role membership because both roles are NOINHERIT. It does not grant the restore login inherited permissions and does not grant any write privileges through the backup role. The protected executor verifies the role flags and SELECT-only grants before accepting the restored database.

## Evidence and boundaries

- Run: `46792755529`
- Failed restore job: `143225102057`
- Executor SHA at failure: `141f8c7f2985d7a9993c5d9919c4f7f4943441c5`
- Source branch: `br-polished-tooth-b6ke4bjm`
- Restore branch: `br-quiet-dust-b6udb4oq`
- The failed job completed `pg_restore`; the restore branch contains the restored synthetic dataset. Do not treat the job as PASS until the corrected protected workflow revalidates the fingerprint and all guards.
- Production remains untouched and on HOLD. No PR merge, Production deployment, branch deletion, or lease extension is implied by this runbook.
