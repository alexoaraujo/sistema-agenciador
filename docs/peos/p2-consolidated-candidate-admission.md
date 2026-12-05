# P2 consolidated candidate admission

PR38 uses a separate GitHub Environment: `AGENCY-P2-Combined-E2E-PR38`. PR32 retains `AGENCY-P2-Combined-E2E`; their leases and credentials must not be shared. The workflow selects the Environment from the closed PR allowlist and the admission script verifies its exact name, single required reviewer, disabled administrator bypass, and main-only deployment policy.

## PR38 Environment variables

- `APP_BASE_URL`: verified stable Preview alias for branch `audit/peos-chain-consolidated-20261204`.
- `AGENCY_E2E_APPROVED_SHA`: current main SHA at dispatch.
- `AGENCY_E2E_MERGE_SHA`: current PR38 merge SHA.
- `AGENCY_E2E_DEPLOYMENT_ID`: exact READY Preview deployment ID.
- `AGENCY_P2_BRANCH_ID`, `AGENCY_P2_ENDPOINT_ID`, `AGENCY_P2_DB_HOST`, `AGENCY_P2_LEASE_EXPIRES_AT`: new disposable source branch and endpoint metadata.

## PR38 Environment secrets

- `VERCEL_READ_TOKEN`
- `AGENCY_P2_NEON_METADATA_TOKEN`
- `AUTH0_OWNER_USERNAME`
- `AUTH0_OWNER_PASSWORD`
- `AUTH0_E2E_MGMT_CLIENT_ID`
- `AUTH0_E2E_MGMT_CLIENT_SECRET`

The E2E workflow grants `id-token: write` only to the protected live job and obtains a short-lived Vercel Trusted Sources token. Never put the owner password, management secret, database URL, or Neon API token in repository variables.

## Protection

- Required reviewer: the sole maintainer (GitHub user ID 325264809).
- `prevent_self_review=false` to preserve the sole-maintainer approval workflow.
- `can_admins_bypass=false`.
- Custom deployment branch policy restricted to `main` only.

## State and gates

Main after exclusive PR39 integration: `37beece2b529beb785243276de115eba96369768`.
PR38 reconciliation head before this Environment-selection change: `e040fc385e1e194a78c1114a01edeb8a417fce14`.
Current disposable Neon source/restore branches are separate, empty/initialized as documented in the PEOS log, with two-hour leases. The source branch has migrations 0001–0007 and a direct runtime role validated with libpq TLS verify-full and channel_binding=require. The application API remains disabled until Auth0 configuration, owner identity and protected E2E admission are complete.

Historical PR32 E2E evidence does not attest PR38. Require fresh full CI, exact Preview deployment, separate environment values/secrets, Auth0 callbacks, 401/403/200 across all five APIs, audit/rollback/logout/expiry, B2 backup/readback/restore, and zero-residue cleanup before considering integration.

No Production deployment, secret write to GitHub, PR38 merge, PR closure, or lease revocation is authorized by this document.
