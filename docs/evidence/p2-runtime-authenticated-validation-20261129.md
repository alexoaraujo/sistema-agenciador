# P2 — runtime authentication and RLS evidence (2026-11-29)

Scope: repository `alexoaraujo/sistema-agenciador`, PR #2, isolated Neon validation branch only. No Production operations and no real freight or customer data.

## Source and infrastructure readback

- PR #2 head at the start of this validation: `08885ce37fe80533e11ac10999714a41e5d64e04`.
- GitHub Foundation CI run `46300881304`: jobs `foundation` and `infrastructure-tooling` completed successfully. The run did not contain an `auth0-neon-e2e` job/check.
- Active ruleset `protect-main` (`28348279`) requires `foundation`, `infrastructure-tooling`, and `auth0-neon-e2e`; it has no bypass actors. PR #2 remains draft.
- GitHub repository Environments page showed no Environments configured. No environment secrets or reviewers were provisioned in this validation.
- Auth0 browser readback: the open application `Sistema Agenciador - CIMD Preview` is Third-party/CIMD and has no Client Secret. It is not the confidential first-party Regular Web Application needed by the Next.js server SDK. The Preview callback and origin were present on this CIMD application; do not treat that as valid server-side client configuration.
- Vercel Preview alias `sistema-agenciador-git-feat-p0-domain-foundation-aoa4.vercel.app` resolves to deployment `dpl_Df87yxawgKE8nzCUdUuc8Zk7fsTf`, READY at source SHA `08885ce37fe80533e11ac10999714a41e5d64e04`. An older redeploy of `4c37e0289c783871ea8415afac8b1096f6941345` failed with `NEXT_NO_VERSION`; it is not the deployment currently assigned to the alias.
- The Preview root returned HTTP 200 and is a static, noindex development page with no business operations. `/auth/login` and `/api/private/authorization` returned HTTP 503 with `{"error":"unavailable"}`, correctly failing closed because Auth0 configuration is incomplete.
- Vercel Preview variables read by name only: `APP_BASE_URL`, `AGENCY_DB_HOST`, and encrypted `DATABASE_URL`. No Auth0 variables were present. No values or credentials are recorded here.

## Neon runtime-login test

Target: project `shiny-waterfall-35503890`, isolated branch `br-damp-bar-b60ylf1z` (`validation/p0-pg19-20261128`), database `agenciador_db`, PostgreSQL `19.0` (`server_version_num=190000`).

The Neon connector executed read-only queries using `role_name=agenciador_runtime_login`. This was a real login as the database role, not a simulated `SET SESSION AUTHORIZATION` from the owner.

Results:

- `session_user=agenciador_runtime_login`, `current_user=agenciador_runtime_login` before role switch, database and PG19 version exact: PASS.
- `SET LOCAL ROLE agenciador_runtime` succeeded. Session and group role flags were checked: NOINHERIT, NOLOGIN for group role, NOBYPASSRLS, NOSUPERUSER, NOCREATEDB, NOCREATEROLE: PASS.
- Membership separation from `agenciador_owner`, `agenciador_migrator`, `agenciador_audit_reader`, and `neon_superuser`: PASS.
- The exact database-role restriction predicate used by `verifyDatabaseOwner()` evaluated true: PASS.
- Synthetic wrong subject: `agency.is_owner()` false and no rows visible in `agency.companies`: PASS (403-equivalent database decision).
- Synthetic wrong issuer with the correct fixture subject: false and no rows visible: PASS.
- Synthetic fixture issuer/subject: `agency.is_owner()` true and the synthetic company row visible: PASS (200-equivalent database decision).
- A subsequent read-only transaction confirmed the local issuer/subject settings were cleared, `agency.is_owner()` false, and no company rows visible: PASS (transaction context cleanup).

All SQL statements in these checks were read-only; transaction-local GUC values were used only for synthetic identity tests. No rows, roles, grants, passwords, or schema objects were changed.

## What this does and does not prove

This validates independent Neon role authentication, least-privilege role switching, RLS filtering, synthetic issuer/subject binding, and transaction-local context cleanup on the isolated branch.

It does **not** prove Auth0 token verification, the Next.js SDK session, the application’s `@neondatabase/serverless` transaction implementation, or end-to-end HTTP 401/403/200. The Preview endpoints remain 503 until the correct first-party Auth0 application and Preview credentials are configured.

## Remaining blockers

1. Create or identify a dedicated first-party **Regular Web Application** in Auth0 for the Next.js server SDK. Do not reuse the Third-party/CIMD client.
2. Configure exact Preview callback `https://sistema-agenciador-git-feat-p0-domain-foundation-aoa4.vercel.app/auth/callback`, logout URL and web origin on that first-party client.
3. Provision protected GitHub Environments and segregated secrets through an authorized GitHub settings channel. The repository currently has none.
4. Add a trusted `auth0-neon-e2e` executor that does not expose credentials to untrusted PR code; preserve the required check and never emit synthetic success.
5. Configure the Vercel Preview runtime with the first-party Auth0 credentials, a generated 32-byte `AUTH0_SECRET`, exact issuer and owner subject, and the isolated Neon runtime connection only.
6. Execute actual browser login/logout/expiry and HTTP checks on the exact Preview SHA: anonymous 401, non-owner 403, authorized owner 200, logout 401, expiry 401. Record only SHA, deployment ID, status codes, timestamps, and cleanup.
7. Reconcile overlapping draft PR #1 and PR #2 before any merge. No merge or Production promotion is authorized by this evidence.

Production remains HOLD. No commercial operation or real data is permitted on this Preview.
