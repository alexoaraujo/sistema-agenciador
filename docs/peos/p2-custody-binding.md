# P2 independent custody binding — proposed / HOLD

This increment does not enable remote backup or remote restore. The legacy
nine-table executor remains unchanged in its external entry point. Profile 2
remains synthetic-only. The new offline validator is a prerequisite for a
reviewed protected main-only executor, not proof of administrative readback.

Separate disposable source, restore and runtime branches and computes. Source
and restore must be non-default, unprotected direct children of the known
Production branch, with purpose-specific names, exact project/endpoint/host,
read-write computes, no pooler, explicit expiry and 90–1440 minutes remaining
at admission. Legacy and Production targets are rejected. Do not extend the
existing runtime lease or repurpose it for custody.

The future protected executor must retrieve authenticated Neon metadata
itself, verify actual environment protections and segregated credentials,
call the binding contract, verify the migration SHA against the seven database
history rows, and reattest before sensitive operations. Caller-provided
synthetic metadata alone is never administrative evidence. The admission
contract does not provision branches, grant roles, fetch secrets or perform
network requests.

P2 source SQL now requires exact ten-table names, NOINHERIT, no replication,
no owner/migrator/runtime/audit-reader/neon_superuser membership, in addition to
existing SELECT-only and FORCE RLS checks. CI executes offline binding
regressions and the existing PG19/age synthetic roundtrip.

Remaining gates: separate short-lived source/restore fixtures, protected
workflow and environments, independent B2 keys and encrypted readback, actual
remote Neon restoration and cleanup. No Production promotion or PR #2 merge.
