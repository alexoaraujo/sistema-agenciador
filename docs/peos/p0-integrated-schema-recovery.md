# P0 integrated schema and independent recovery gate

The Vercel Preview branch points at Neon project shiny-waterfall-35503890, validation branch br-damp-bar-b60ylf1z, endpoint ep-spring-sun-b6kyphkb. Before applying migrations 0004 and 0005, the branch was attested as non-default/non-primary, the Vercel Preview-only expected host matched the Neon endpoint, existing vehicle and freight counts were zero, and there was one owner row. 41 migration statements plus the baseline guard succeeded atomically. Existing row counts were unchanged; new ledger objects and guards were present, runtime access remained denied. No production SQL.

This change makes the existing owner authorization route fail closed unless the integrated schema includes the expected receipt/reversal tables with forced RLS, ledger, enabled append-only triggers and denied runtime financial privileges. Owner HTTP 200 on the new SHA therefore includes this bounded schema attestation, not proof of operational writes.

Preview only: absolute and inactivity duration of the SDK session are 60 seconds. The real E2E checks a fresh owner login, HTTP 200 before expiration and HTTP 401 after 70 seconds without activity, then logout. Local development retains previous session limits and Production remains disabled. MFA challenge evidence remains separate; do not infer MFA from successful login.

The recovery gate now restores synthetic data into a second fresh PostgreSQL 19 container with a different system identifier, verifies dump and roles checksums, restores roles without passwords, ACLs, ledger, RLS and runtime denial. No real backup data, external custody or provider-outage recovery is proven by this test. The dump is removed with the runner. Do not publish confidential dumps as ordinary CI artifacts.

Remaining gates: independent live Neon concurrent connections (requires dedicated protected connection custody), external encrypted backup/readback/restore, MFA policy and actual challenge, final review. Keep both PRs Draft and Production HOLD.
