# P2.2 — protected direct runtime preflight

New workflow: .github/workflows/agency-p2-runtime.yml. Pull requests and pushes run a secretless binding/hash selftest only. Protected probe requires main workflow_dispatch, exact approved SHA, audited image handoff, and Environment AGENCY-P2-Runtime-Preflight (main-only, named maintainer review, no admin bypass; maintainer self-review only if explicitly allowed). No production or shared Preview credentials.

Environment variables: AGENCY_P2_BRANCH_ID, AGENCY_P2_ENDPOINT_ID, AGENCY_P2_DB_HOST, AGENCY_P2_LEASE_EXPIRES_AT (UTC). Secrets: AGENCY_P2_RUNTIME_DATABASE_URL (direct host, runtime login, sslmode=verify-full&channel_binding=require), AGENCY_P2_NEON_METADATA_TOKEN (project scoped, only metadata GETs; do not use an admin token if suitable limited access cannot be obtained). No secrets in repo variables or PR comments.

The probe validates project/branch/endpoint via Neon API before and after connecting, requires an expiring non-default peos-p2-* child of production, rejects expired or >24-hour leases, and uses read-only libpq with system CA, strict TLS and channel binding. It checks actual SSL, PG19, restricted login membership, FORCE RLS on all ten tables, runtime DML denial, hidden migration history, no anonymous rows and all seven expected migration hashes. No fixture or DML is issued. It does not establish Auth0/HTTP transport, live CRUD, B2 custody or branch deletion.

Do not extend or reuse an expired lease. Provision a fresh disposable branch for later acceptance when Auth0 and the protected environment can be configured. Main bootstrap and protected dispatch remain separate administrative gates. Production remains active; no merge or promotion authorized.
