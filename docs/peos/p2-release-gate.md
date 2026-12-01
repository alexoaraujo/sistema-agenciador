# P2 release gate — HOLD (2026-11-28)

Scope: sistema-agenciador only, PR #2. No Production changes.

## Evidence
- SHA 9b10c0f7a9f54aa4b4c6b459446e29c5378484b9, run 46116448305: foundation PASS; infrastructure-tooling FAIL before install.
- SHA 6da47500bea015bc804a081fd41dc8a2f2d443ed, run 46116665412: foundation PASS; tracked infrastructure-tooling FAIL; tooling-remediation-candidate FAIL.
- Candidate artifact 15252351250, ZIP SHA256 b7214009fe1e5d114cdc97b44419c54ade7846f62a7bc063c2c361b060cd38e7, digest verified. Compatible non-force resolution left 41 vulnerabilities (1 critical, 21 high, 18 moderate, 1 low), down from 42. CLI versions remained neon 9.10.0 and vercel 68.0.0. Do not commit candidate as remediation, execute vulnerable CLIs with secrets, or weaken audit gates.
- main SHA 91c23d906100450d2571141ab93e35135cc19295; protected=false; zero rulesets. PR #2 draft and mergeable does not imply eligible.
- Preview deployment dpl_53LXEaeSeyJ9FDj41sKdYA8g8hMH READY, SHA 9b10c0f7a9f54aa4b4c6b459446e29c5378484b9, not Production. Re-attest for final SHA.
- Neon project shiny-waterfall-35503890, isolated branch br-damp-bar-b60ylf1z, endpoint ep-spring-sun-b6kyphkb. Runtime API auth=no_login. Vercel DATABASE_URL is nonfunctional; AGENCY_DB_HOST attested. No independent login or real Auth0 E2E.

## Superseding evidence — SDK-only
- SHA d0ad524b521b29a1333ad6f0f5fddb504e38927b, run 46117221918: both foundation and infrastructure-tooling PASS on Node 26; both lockfiles and audits passed. The two vulnerable CLI packages were removed, not patched. The historical candidate remains rejected.
- Vercel deployment dpl_Ag4iA2CssdUNJhz1xRthCgvwBE4k READY at that SHA. Stable branch alias verified. APP_BASE_URL configured in Preview only; a subsequent deployment must incorporate it.
- Rechecked main: unprotected, zero rulesets. Runtime authentication remains no_login; credential activation blocked. Auth0 administrative access unavailable. Production HOLD.
- New local synthetic HTTP 401 test and additional runtime/group role checks are pending CI. Local 401 does not constitute real Auth0/Neon E2E.

## Required repository controls (proposed, not applied)
Protect refs/heads/main, require PRs and up-to-date required checks foundation and infrastructure-tooling (select exact check names from GitHub). Require resolution of review threads, prevent force pushes/deletion, no admin bypass. A single maintainer cannot approve their own PR; choose an enforceable approval policy consistent with available reviewers and plan, and document that limitation. Add an independently trusted integrated-auth check before operational release; never use a successful mock or a documentary attestation as real E2E. Do not merge either overlapping draft without reconciliation.

## Credential custody and real acceptance
An authorized operator must activate a password for the existing SQL-created runtime role using supported Neon administrative channels, preserving NOINHERIT, NOBYPASSRLS, NOCREATEDB, NOCREATEROLE, and no owner/migrator/audit/admin membership. Prior tool refused password mutation; do not circumvent it. Replace Preview-only DATABASE_URL directly in Vercel secret settings; never send passwords through chat or commit them. Verify exact isolated endpoint and independent session_user/current_user with runtime only. Separate migrator and auditor credentials from Vercel runtime.

In Auth0, configure dedicated Regular Web Application, exact branch Preview origin and callback /auth/callback, logout URL, MFA and disabled public signup where supported. Bind a verified real issuer/subject to the singleton owner identity through authorized migration custody on an isolated validation database; do not replace synthetic data in the existing branch without explicit authorization. Store only runtime application credentials in Preview, never administrative SDK credentials. No Production settings.

Validate protected deployment access independently of Auth0. On the exact approved SHA and isolated database, record actual application responses: unauthenticated 401, authenticated test identity not matching owner 403, MFA-authenticated authorized owner 200, logout 401, expired session 401. Confirm wrong issuer rejection, no cache, least privilege and transaction context cleanup. Use distinct authorized test identity, no public signup or MFA bypass. Do not export cookies, tokens or passwords in evidence. Record SHA, deployment ID, branch ID, test timestamp, statuses and cleanup outcome.

## Release policy
Both tracked lockfiles must pass audits and npm ci on Node 26, branch protection must be verified, Auth0/Neon real E2E must pass, reviewer and maintainer decisions recorded, no overlapping PR merge. Until then PR #2 stays draft and operational modules are not released. Production remains HOLD.


## Superseding readback — 2026-12-01

The historical status above is superseded where it conflicts with this dated readback.

### GitHub and exact PR SHA
- Default branch `main`: `91c23d906100450d2571141ab93e35135cc19295`. Its current Git tree contains only `README.md`; the P2 workflow is not present on the default branch.
- Active repository ruleset `protect-main`, ID `28348279`, targets only `refs/heads/main`. Enforcement is active; bypass actors are empty and `current_user_can_bypass=never`. It blocks deletion and non-fast-forward updates, requires a pull request and resolved review threads, and requires status contexts `foundation`, `infrastructure-tooling`, and `auth0-neon-e2e`. Required approving-review count is currently zero.
- PR #2 remains Draft and unmerged. Its current head is `3d62c4792ac4dc80b97a03675c1140afc1822312`.
- Push run `46566740465` passed foundation, infrastructure-tooling, Auth0 preflight, and real Auth0 E2E. Push runs `46566740516` (PG19 financial concurrency/recovery), `46566740459` (backup contract), `46566740503` (custody vulnerability audit), `46566740573` (workflow lint), and `46566740470` (P2 binding selftest) also passed. PR-event runs for foundation, custody audit, backup contract, financial concurrency, Neon concurrency, and P2 binding selftest passed.
- Real Auth0 E2E on this exact SHA returned anonymous 401, non-owner 403, owner 200, logout 401, natural session expiration 401, and verified deletion of the temporary non-owner. The five operational routes intentionally remained disabled and returned 503 for the owner; this is not the operational CRUD HTTP E2E.
- Preview deployment `dpl_7qG5TQPCdR1k8stPAQiEquGm2sRc` is READY for this exact SHA. No Production promotion occurred.

### Isolated Neon P2 catalog attestation
- Project `shiny-waterfall-35503890`; disposable branch `peos-p2-runtime-20261201-0156`, ID `br-autumn-sun-b60f5nqv`, parent `br-muddy-snow-b6kuslay`, `default=false`; endpoint `ep-proud-sound-b6zheovc`; direct host `ep-proud-sound-b6zheovc.c-2.sa-east-1.aws.neon.tech`; expiry `2026-12-01T21:00:00Z`.
- Read-only catalog checks passed on PostgreSQL 19.0: exactly ten agency tables; all ten owned by `agenciador_owner` with RLS and FORCE RLS; five `runtime_read` policies; runtime has SELECT only on the five operational entities and no direct DML; audit-reader SELECT is restricted to audit/history tables; runtime and login flags are non-superuser, non-BYPASSRLS, NOINHERIT, and no owner/migrator/audit/neon_superuser membership; migration history is hidden from runtime; seven migrations and their manifest hashes match; no anonymous owner data.
- The branch contains zero owner identities, audit events, companies, drivers, vehicles, loads, or freights. This is catalog/session evidence through the Neon connector, not the protected external libpq TLS probe.
- Corrected `db/validation/p2-readonly-catalog.sql` in commit `3d62c4792ac4dc80b97a03675c1140afc1822312`. The prior query incorrectly expected seven tables and counted every policy on the five operational tables as a runtime policy. The corrected query covers all ten tables and filters exactly the five `runtime_read` policies; its seven checks all returned true on the isolated P2 branch.

### Remaining P2 blockers
- `AGENCY-P2-Runtime-Preflight` is not present in the GitHub Environment list. Its intended policy remains main-only, named reviewer `alexoaraujo`, no administrative bypass.
- The intended four Environment variables are:
  - `AGENCY_P2_BRANCH_ID=br-autumn-sun-b60f5nqv`
  - `AGENCY_P2_ENDPOINT_ID=ep-proud-sound-b6zheovc`
  - `AGENCY_P2_DB_HOST=ep-proud-sound-b6zheovc.c-2.sa-east-1.aws.neon.tech`
  - `AGENCY_P2_LEASE_EXPIRES_AT=2026-12-01T21:00:00Z`
- The two Environment secrets remain unprovisioned/readback-unverified: `AGENCY_P2_RUNTIME_DATABASE_URL` (direct runtime-login URL with `sslmode=verify-full&channel_binding=require`) and `AGENCY_P2_NEON_METADATA_TOKEN` (project-scoped read-only metadata access only). No token value was supplied; do not substitute a broad administrative API key.
- `.github/workflows/agency-p2-runtime.yml` is present only on the PR #2 branch. GitHub `workflow_dispatch` requires the workflow to exist on the default branch; therefore the protected-probe cannot be dispatched from this unmerged branch. On push/PR, only the secretless binding selftest passed; dispatch authorization, preflight, and protected-probe were correctly skipped.
- External libpq TLS `verify-full` plus `channel_binding=require`, Neon API before/after attestation, and the protected-probe remain unexecuted. The available GitHub connector can update repository files and read rulesets but does not expose the Environment administration/secrets endpoints; browser automation was unavailable in this session.
- Do not copy credentials into Vercel, repository variables, PR comments, or source. Do not reuse the earlier Preview runtime URL for this new P2 branch.

### Release decision
PR #2 remains Draft and unmerged. The P2 direct-runtime probe and operational HTTP CRUD E2E remain blocked by the missing protected Environment, its two segregated secrets, and the fact that the dispatch workflow is not yet on `main`. Keep Production in HOLD and do not enable operational routes or promote any deployment.
