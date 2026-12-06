# Protected admission — isolated staging, not merge admission

This stacked proposal extends PR #52. It does not change main, Production, PR #38 or ruleset 28348279.

The verifier requires every protected job to complete successfully within 60 minutes (strict boundary, missing/future completion rejected), verifies exact PR/base/head/merge/source/run attempts, logs, migration blobs and ciphertext fingerprints. It returns the earliest expiration. The publisher uses a checkout of protected main and a dedicated GitHub App installation token scoped to commit statuses on this repository. Only PR38 is currently supported. Other profiles fail closed.

## Staging
Provision a dedicated GitHub App (commit statuses write only, install exclusively on this repo), protect AGENCY-Protected-Admission-Publisher so only trusted main can access its private key, configure environment variables PEOS_ADMISSION_APP_ID, PEOS_ADMISSION_INSTALLATION_ID, PEOS_ADMISSION_PROFILE_JSON, and secret PEOS_ADMISSION_APP_PRIVATE_KEY. Profile fields: pr (number), main, head, merge, source (40-hex SHA), e2e, custody (positive run IDs). Never reuse evidence after main changes.

The workflow runs on explicit main dispatch only, performs no candidate checkout and publishes only to the exact merge SHA. It can publish success only under peos-protected-admission-staging, which is NOT a required check. No environment variable can enable final admission. Missing credentials/API access cannot revoke a prior status; this limitation does not confer merge admission in staging.

## Enforcement blockers
GitHub status checks have no configurable per-evidence TTL. A scheduled refresh cannot guarantee freshness at merge because of delays, cancellation or API errors. The actual merge control must independently enforce validity at the integration boundary, bind the reviewed base/head/merge/run attempts, reject stale or absent evidence and prevent alternate merge paths; no exception to existing protections is authorized. Evaluate supported native controls and prove the integration boundary on an isolated test repository before selecting an architecture. Do not claim that a polling job or a timestamp in a status description is enforcement. The verifier is evidence-only; current Neon cleanup, administrative Auth0, Vercel residuals and human release approval remain separate gates.

The final context peos-protected-admission remains unavailable by design. The new ruleset JSON is disabled and must remain separate from the existing ruleset. Pin the final required context to the dedicated App ID only after all operational/infrastructure profiles, positive and negative live cases, actual merge-time expiry, and readback of the original ruleset have been validated. Never overwrite the existing rule from a partial snapshot. Only then add the new required check before retiring legacy auth0-neon-e2e.

Do not merge either PR automatically. Stacked scope and actionlint checks are separate from live protected E2E and cannot substitute for it.

## Immutable dispatch identity
The staging job is eligible only for a same-repository main workflow_dispatch before the protected Environment is requested. Checkout is pinned to github.sha, not a moving ref. The workflow SHA, dispatch SHA, checked-out commit and current main must agree before token minting and status publication. Invalid merge targets are rejected. The App private key is excluded from the environment passed to gh, git and the evidence verifier. The protected Environment branch policy remains mandatory; these guards do not protect a maliciously modified workflow by themselves. Offline checks reject the wrong branch, wrong event and missing executor SHA. Staging remains incapable of publishing a final required admission context.
