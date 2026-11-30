# PEOS — Auth0 → Next.js → Neon required E2E gate

This runbook defines the protected GitHub Actions gate `auth0-neon-e2e` for PR #2. It is Preview-only. It never deploys, migrates, writes business data, or promotes Production.

## What the gate proves

The workflow is split into three jobs. `auth0-neon-e2e-preflight` has no Environment binding and receives no Auth0/Vercel secrets or Environment variables; it verifies PR scope, required reviewers, disabled administrator bypass, and the exact custom branch allowlist using only the GitHub token. Only after preflight succeeds does `auth0-neon-e2e-run` bind `AGENCY-Preview-E2E`, wait for GitHub Environment approval, and load its credentials. The final `auth0-neon-e2e` aggregate check fails unless both preflight and the real E2E runner succeed. This prevents an unprotected Environment from exposing credentials to a job whose first step merely checks whether protection exists.

The E2E runner resolves a Vercel deployment by the exact PR head SHA and verifies its project, branch, Preview target, and READY state before opening the URL. It then establishes Vercel Deployment Protection access with a short-lived GitHub OIDC token (no persistent Vercel bypass secret) and uses a pinned Playwright browser to run:

1. Anonymous request to `GET /api/private/authorization` → HTTP 401.
2. A freshly created Auth0 database user with zero roles → HTTP 403.
3. The configured owner Auth0 account → HTTP 200, including the server-side Neon owner check.
4. Logout of both sessions → HTTP 401 after each logout.

The temporary non-owner is created with a random password, marked as email-verified to avoid email delivery, checked for zero roles, and written to a runner-local file with mode 0600. An unconditional cleanup step deletes it and verifies that the Management API returns 404. The app requests only `openid profile` (no `offline_access`), so the test does not issue refresh tokens; its browser contexts are isolated to the ephemeral runner and are destroyed when the job ends. No test passwords, tokens, cookies, or browser state are uploaded as artifacts.

## GitHub Environment — required before adding secrets

Create `AGENCY-Preview-E2E` in repository Settings → Environments, then configure:

- Required reviewer(s): at least one authorized reviewer.
- Administrator bypass: disabled (`can_admins_bypass=false`).
- Deployment branch policy: custom branch policies only; exactly `feat/p0-domain-foundation`. Do not enable all branches or wildcard patterns.
- Do not add any secret until the protection rules and branch allowlist have been read back and verified.

The workflow reads the Environment API and fails unless a required-reviewer rule exists, administrator bypass is disabled, and the custom branch allowlist contains exactly the approved branch. If self-review is disabled, a reviewer other than the PR author must approve the job. Do not weaken branch restrictions to get a green check.

## Environment variables

Set these as variables in `AGENCY-Preview-E2E`:

| Variable | Value / purpose |
|---|---|
| `AUTH0_E2E_CONNECTION` | Exact Auth0 database connection name enabled for the Regular Web Application. Confirm under Auth0 → Authentication → Database. `Username-Password-Authentication` is only a candidate if that is the actual tenant connection. |
| `AUTH0_E2E_EMAIL_DOMAIN` | `example.com` is the recommended non-deliverable test domain if accepted by the tenant's database connection; the test user is created with `email_verified: true` and no verification email is sent. Otherwise use a dedicated test domain you control. |

The workflow rejects placeholder values: the connection name must begin with an alphanumeric character and contain only letters, digits, spaces, periods, underscores, or hyphens; the email domain must be a valid multi-label DNS name (at least one dot), without leading/trailing dots or invalid labels. Use the exact connection name read from the Auth0 tenant and a domain you control for disposable identities.

The workflow pins the Auth0 tenant, Vercel project ID, Vercel team ID, PR number, and source branch in reviewed code. It derives the expected SHA from the authenticated GitHub event (or verifies the open PR head for a branch-push run), then discovers the matching Preview deployment by project, branch, and that exact SHA. The required Environment approval is therefore attached to the same run and commit; no manually maintained SHA variable can become stale.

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

The workflow requests this audience and sends the short-lived token only to the verified Preview origin to establish Vercel's scoped cookie. It rejects cross-origin redirects and never sends the OIDC token to Auth0 or Neon.

## Dependency and runner policy

Playwright `1.65.1` is installed in a runner-temporary directory, not added to the application dependencies or root lockfile. npm generates a temporary lockfile and the workflow runs `npm audit --audit-level=high` against it before installing Chromium. The existing Node.js 26 application lockfile remains unchanged.

## Release rule

A green `auth0-neon-e2e` check is meaningful only for the exact SHA supplied by the authenticated GitHub event; push-triggered runs additionally verify that the same SHA is the head of the still-open PR #2. Missing secrets, an unprotected Environment, branch-policy drift, Vercel mismatch, Auth0 login failure, database failure, any HTTP status mismatch, or cleanup failure all fail the job.

PR #2 remains Draft until the required check and all other required checks pass. Production remains HOLD.
