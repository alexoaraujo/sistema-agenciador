# PEOS — Auth0 → Next.js → Neon required E2E gate

This runbook defines the protected GitHub Actions gate `auth0-neon-e2e` for PR #2. It is Preview-only. It never deploys, migrates, writes business data, or promotes Production.

## What the gate proves

The workflow is split into three jobs. `auth0-neon-e2e-preflight` has no Environment binding and receives no Auth0/Vercel secrets or Environment variables; it validates only the PR number, base branch, source repository, source branch, and exact event SHA. It deliberately does not query Environment administration endpoints: the workflow `GITHUB_TOKEN` cannot reliably read required-reviewer metadata, and the previous query returned a false negative even though the protection was configured in GitHub Settings. Only after preflight succeeds does `auth0-neon-e2e-run` bind `AGENCY-Preview-E2E`. GitHub natively enforces that Environment's required reviewer, administrator-bypass setting, and exact deployment-branch allowlist before any Environment secrets or variables are released to the runner. The final `auth0-neon-e2e` aggregate check fails unless both preflight and the real E2E runner succeed.

The E2E runner resolves a Vercel deployment by the exact PR head SHA, then calls `GET /v2/deployments/{id}/aliases` and requires the stable `APP_BASE_URL` branch alias to be assigned to that exact READY deployment. The Auth0 SDK callback URL and Playwright browser therefore use the same origin. It establishes Vercel Deployment Protection access on that alias with a short-lived GitHub OIDC token (no persistent Vercel bypass secret) and uses a pinned Playwright browser to run:

1. Anonymous request to `GET /api/private/authorization` → HTTP 401.
2. A freshly created Auth0 database user with zero roles → HTTP 403.
3. The configured owner Auth0 account → HTTP 200, including the server-side Neon owner check.
4. Logout of both sessions → HTTP 401 after each logout.

The temporary non-owner is created with a random password, marked as email-verified to avoid email delivery, checked for zero roles, and written to a runner-local file with mode 0600. An unconditional cleanup step deletes it and verifies that the Management API returns 404. The app requests only `openid profile` (no `offline_access`), so the test does not issue refresh tokens; its browser contexts are isolated to the ephemeral runner and are destroyed when the job ends. No test passwords, tokens, cookies, or browser state are uploaded as artifacts.

## GitHub Environment — required before adding secrets

Create `AGENCY-Preview-E2E` in repository Settings → Environments, then configure:

- Required reviewer: `@alexoaraujo`.
- Prevent self-review: disabled (the single maintainer may approve their own run).
- Administrator bypass: disabled.
- Deployment branch policy: selected branches only; exactly `feat/p0-domain-foundation`. Do not enable all branches or wildcard patterns.

These settings were read back in GitHub Settings. The E2E preflight and runner execute only on a `push` to `feat/p0-domain-foundation`: GitHub's environment branch policy evaluates the branch ref, while a `pull_request` workflow uses a merge ref (`refs/pull/.../merge`) and is not an allowed deployment ref. The push preflight verifies that PR #2 is still open and that its head SHA is exactly the pushed SHA. The runner's `environment: AGENCY-Preview-E2E` binding is the enforcement point; GitHub holds it before secrets are made available until the required approval is given. The required `auth0-neon-e2e` check is produced by that push run on the same commit. Do not remove the Environment binding to get a green check.

## Environment variables

Set this variable in `AGENCY-Preview-E2E`:

| Variable | Value / purpose |
|---|---|
| `APP_BASE_URL` | `https://sistema-agenciador-git-feat-p0-domain-foundation-aoa4.vercel.app` — stable Preview alias for the approved branch. It must be identical to the Vercel Preview `APP_BASE_URL` and must resolve to the deployment selected by exact SHA. |

The Auth0 tenant's existing owner identity is on the `Username-Password-Authentication` database connection; the workflow pins this exact connection name in reviewed code. It also pins `example.com` as the reserved, non-deliverable test email domain; the temporary user is created with `email_verified: true`, so no email is sent. These are non-secret test constants, not Environment variables. The previous placeholder variables `AUTH0_E2E_CONNECTION` and `AUTH0_E2E_EMAIL_DOMAIN` are no longer consumed.

The workflow pins the Auth0 tenant, Vercel project ID, Vercel team ID, PR number, and source branch in reviewed code. It derives the expected SHA from the authenticated GitHub event (or verifies the open PR head for a branch-push run), discovers the matching Preview deployment by project, branch, and exact SHA, then verifies that the stable branch alias is assigned to that deployment. The required Environment approval is attached to the same run and commit; manually maintained `AGENCY_E2E_APPROVED_SHA` and `AGENCY_E2E_DEPLOYMENT_ID` variables are not consumed.

## Environment secrets

Set these only after Environment protections are verified:

| Secret | Purpose |
|---|---|
| `VERCEL_READ_TOKEN` | Project-scoped, read-only Vercel token used only to attest deployment metadata. |
| `AUTH0_OWNER_USERNAME` | Username/email for the existing Auth0 owner account. |
| `AUTH0_OWNER_PASSWORD` | Password for that owner account. |
| `AUTH0_E2E_MGMT_CLIENT_ID` | Dedicated Auth0 M2M client ID for temporary test-user lifecycle. |
| `AUTH0_E2E_MGMT_CLIENT_SECRET` | Dedicated Auth0 M2M client secret. |

The dedicated Auth0 M2M client must be authorized for the Auth0 Management API with only `create:users`, `read:users`, and `delete:users`. Do not reuse a tenant administrator's personal credentials or the application's owner credentials for Management API access. The owner login must resolve to the same subject configured in the Preview deployment and the isolated Neon owner row; otherwise the 200 test fails. The owner username/password are separate login credentials and must be entered directly as Environment secrets; never commit them or send them in chat.

## Vercel Trusted Sources

The project `sistema-agenciador` was configured through the Vercel project API to accept GitHub Actions OIDC tokens only when the repository, repository/owner IDs, `AGENCY-Preview-E2E` environment, the `pull_request` or narrowly scoped `push` event, source branch/ref, and `Foundation CI` workflow claims match. The destination is `preview` only.

- OIDC issuer: `https://token.actions.githubusercontent.com`
- Audience: `https://github.com/alexoaraujo`
- Immutable subject: `repo:alexoaraujo@325264809/sistema-agenciador@1475209225:environment:AGENCY-Preview-E2E`
- Legacy subject is also included for compatibility with repositories that have not opted into immutable subjects.
- Production is not an allowed destination.

The workflow requests this audience and sends the short-lived token only to the verified stable Preview alias to establish Vercel's scoped cookie. It rejects cross-origin redirects and never sends the OIDC token to Auth0 or Neon.

## Dependency and runner policy

Playwright `1.65.1` is installed in a runner-temporary directory, not added to the application dependencies or root lockfile. npm generates a temporary lockfile and the workflow runs `npm audit --audit-level=high` against it before installing Chromium. The existing Node.js 26 application lockfile remains unchanged.

## Release rule

A green `auth0-neon-e2e` check is meaningful only for the exact SHA supplied by the authenticated GitHub event; push-triggered runs additionally verify that the same SHA is the head of the still-open PR #2. Missing secrets, an unprotected Environment, branch-policy drift, Vercel mismatch, Auth0 login failure, database failure, any HTTP status mismatch, or cleanup failure all fail the job.

The workflow uses a concurrency group per ref so a newer branch push cancels an older in-progress E2E attempt. PR #2 remains Draft until the push-generated `auth0-neon-e2e` check and all other required checks pass. Production remains HOLD.
