# P2 — isolated acceptance

Migration 0007 adds an immutable delivery attestation (reference, SHA-256, owner subject, database timestamp); it is not a third-party signed or verified delivery certificate. The document remains outside the database; UI computes the digest locally. Closing requires the persisted attestation and reconciled commission ledger. No invented legacy evidence: existing delivered/closed rows without evidence block the migration.

Fresh PG19 bootstrap: `python3 scripts/admin/agency-bootstrap-pg19.py` emits one transaction after verifying all 7 source hashes. Execute only on an explicitly attested empty disposable database; it checks the schema and roles are absent. The history records version, digest, actual checked-out commit, executor and timestamp in the same transaction as migration execution. It is an append-only local history, not independent custody; DDL administrators can still tamper. No stamping pre-existing 0005/0006 environments.

The five UI modules live at /operacoes, server-side SDK session + owner gate and Preview-only activation. API requires 0007 + matching SHA-256 manifest; current shared 0005 Preview must remain disabled. UI supports list/pagination/create/edit/archive/cancel and document, confirmation, state and delivery attestations. No real customer data, no receipt/reversal API or commercial operation.

Dedicated Preview prerequisites: independent runtime login password on disposable branch; separate branch-scoped DATABASE_URL, AGENCY_DB_HOST, AGENCY_OPERATIONAL_DB_HOST, AGENCY_OPERATIONAL_API_ENABLED=true, APP_BASE_URL; isolated Auth0 application/session secret and exact callbacks/logout/origins; Preview protection and exact-SHA binding. Existing global Preview variables must not be relied upon. Never expose secrets to logs or commit. E2E real CRUD remains separate from local HTTP + PG19 integration and existing disabled-route Auth0 E2E.

External backup contract currently targets the legacy nine-table validation source only. Do not redirect it to a P2 database until the ten-table contract, custody privileges and restore verification have been independently revised. Production HOLD; do not merge or promote.
