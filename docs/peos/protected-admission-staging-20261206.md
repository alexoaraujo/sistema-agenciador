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

## Merge-time admission design

The final admission path is the GitHub Actions job `peos-protected-admission` on `merge_group: checks_requested`, not the staging commit-status publisher. GitHub runs this workflow against a merge-group SHA; the job validates that SHA and returns its own required check. This makes evidence age a decision made during the merge-queue build, rather than relying on a success status that can remain visible after its evidence expires.

The merge-queue configuration must be `MERGE`, `max_entries_to_merge=1`, `min_entries_to_merge=1`, `min_entries_to_merge_wait_minutes=0`, `max_entries_to_build=1`, `grouping_strategy=ALLGREEN`, and a finite check-response timeout. The verifier currently requires the merge-group ref form `gh-readonly-queue/main/pr-{number}-{head_sha}` and exactly two commit parents ordered as base SHA then PR head SHA. If GitHub emits a different shape, the job fails closed. These assumptions require a real merge_group run before activation; synthetic tests are not proof of the live event shape.

The final ruleset must require the `peos-protected-admission` status from GitHub Actions integration ID 15368 and require the merge queue. The job name is deliberately exact and has no job-level `if` that could turn an unexecuted admission into a successful skipped check. It verifies that the workflow ref is the trusted main-branch workflow, that the workflow SHA is an ancestor of the merge-group base SHA, the group SHA matches the event, the PR number/head/base/merge SHAs match, the group commit parent binding is exact, and the complete evidence bundle is within the 60-minute freshness limit. It re-reads the PR and main after verification.

The profile variable `PEOS_ADMISSION_PROFILE_JSON` contains only the exact PR, base/head/merge/source SHAs and E2E/custody run IDs; it contains no credentials. A profile mismatch, absent profile, expired run, skipped job, missing log marker, changed main, or mismatched merge-group envelope fails the required job. Only the currently approved PR38 profile is prepared; all other PRs fail closed until separately attested.

## Import state and migration sequence

Ruleset `28348279` (`protect-main`) remains active with its three original required checks, strict policy, review-thread resolution, deletion and force-push protection, and zero bypass actors. The imported ruleset `28863185` (`PEOS protected admission - staging`) is disabled and contains only a status-check requirement; it is not the final merge-queue configuration and must remain disabled. The final JSON must be regenerated after this merge-group workflow is in main and its trusted workflow SHA has been read back. Do not activate the current staging ruleset or delete the legacy context yet.

After live merge_group positive/negative tests and a complete ruleset readback, add the new merge-queue ruleset while retaining the original. Validate the new required check on a real queue build. Only then update the original ruleset to retire `auth0-neon-e2e`, preserving `foundation`, `infrastructure-tooling`, strictness, reviews, review-thread resolution, deletion, non-fast-forward, code-quality and no-bypass settings. This requires explicit administrative action; this PR does not edit rulesets or enable the merge queue.

The GitHub App publisher described in the Staging section is optional diagnostics only and publishes `peos-protected-admission-staging`. It is not the final admission authority and is not needed by the merge-group job, which uses the GitHub Actions job check from integration ID 15368.
