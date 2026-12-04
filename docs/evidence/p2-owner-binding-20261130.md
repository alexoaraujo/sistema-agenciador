# P2 — Auth0 owner binding on isolated Neon branch (2026-11-30)

Scope: `alexoaraujo/sistema-agenciador`, PR #2 Preview only, Neon validation branch only. No Production operations.

## Owner identity binding

- Neon project: `shiny-waterfall-35503890`.
- Validation branch: `br-damp-bar-b60ylf1z` (`validation/p0-pg19-20261128`); `default=false`, `primary=false`.
- Production branch is a different ID: `br-muddy-sound-b6kuslay`; it was not targeted.
- Database: `agenciador_db`, PostgreSQL 19.0.
- Auth0 issuer bound: `https://web-sistema-agenciador.us.auth0.com/`.
- The exact owner subject supplied by the maintainer was stored in Vercel Preview and then bound to the single row in `agency.owner_identity`. The raw subject is intentionally omitted from this public evidence.
- Conditional UPDATE matched exactly one prior synthetic fixture row (`https://synthetic.invalid/`, `fixture-owner`) and returned exactly one row. No other identity rows were changed.
- The Auth0 application inspected in the connected dashboard is named `Sistema Agenciador - Preview`, ownership `First-party`, type `Regular Web Application`, tenant `web-sistema-agenciador.us.auth0.com`, Client ID matches the Preview variable. Client Secret is configured in the application and held as a Vercel Sensitive variable; no secret values are recorded.

## Runtime database tests

Executed with the actual PostgreSQL login `agenciador_runtime_login`, then `SET LOCAL ROLE agenciador_runtime`, on the isolated branch. All statements were read-only except the one conditional owner-identity UPDATE described above.

- Correct Auth0 issuer + maintainer subject: `agency.is_owner() = true`; one synthetic company row visible through RLS.
- Different subject with correct issuer: `agency.is_owner() = false`; zero company rows visible.
- Correct subject with incorrect issuer: `agency.is_owner() = false`; zero company rows visible.
- Runtime login identity and role switch verified; PostgreSQL `server_version_num=190000`.
- No changes to Production, freight/business data, or audit rows were made by these tests.

## HTTP E2E and required check status

- Vercel deployment `dpl_H38HfdRmCxNMtG8vGyU3KteRjtSA` was READY at commit `551e49a74d0d981e6522accd53f261cd27163161`.
- Automated access to the deployment was blocked by Vercel Deployment Protection (HTTP 401 at the Vercel access layer, not the application endpoint). Browser profile listing and TinyFish browser automation failed internally. A temporary Vercel share link created during the access attempt was revoked; no persistent protection bypass was retained.
- Therefore application HTTP 401, authenticated non-owner HTTP 403, and owner HTTP 200 are **NOT YET VERIFIED**. Database-level RLS decisions are not represented as HTTP E2E passes.
- Current `.github/workflows/domain-ci.yml` defines only `foundation` and `infrastructure-tooling`. The active `protect-main` ruleset also requires `auth0-neon-e2e`, which is absent from the check runs. No synthetic or manually fabricated successful check was created.
- GitHub repository Environments were not provisioned; do not expose Auth0/Neon secrets to untrusted pull-request code. A trusted protected executor and an authenticated browser session are required.

## Release decision

PR #2 remains Draft and unmerged. Production remains HOLD. The missing HTTP E2E and required `auth0-neon-e2e` check remain release blockers.
