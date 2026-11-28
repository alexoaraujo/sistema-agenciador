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
