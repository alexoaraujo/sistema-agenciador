# PEOS protected admission — staged App merge controller

Status: staged implementation; no ruleset activation, merge, credential rotation or Production change.

## Existing protections read back

Ruleset `28348279` (`protect-main`) is active on `main` and currently requires `foundation`, `infrastructure-tooling`, and legacy `auth0-neon-e2e` from GitHub Actions integration 15368. It also retains strict status checks, pull-request review-thread resolution, code-quality errors, deletion protection, non-fast-forward protection, and zero bypass actors.

Ruleset `28863185` (`PEOS protected admission - staging`) is disabled. It contains only a required-status-check rule without an integration binding. It must remain disabled and is not the final policy.

## Fail-closed evidence verifier

`scripts/validation/peos-protected-evidence.mjs` requires every expected protected job to complete successfully within 60 minutes (strict boundary; missing, future, or expired completion times are rejected). It verifies exact repository, workflow, main/head/merge/source SHAs, merge parents, run attempts, job set and conclusions, timestamped log markers, matching encrypted-backup fingerprints, and migration manifest/blob identity. It rejects skipped jobs and incomplete/truncated evidence. It returns the earliest evidence expiry.

The verifier is profile-driven. The current operational profile is restricted to PR #38 by the controller. Other PRs fail closed until a separately reviewed evidence profile is prepared.

## Merge controller for a personal-account repository

This repository is public and owned by a personal GitHub user. The Merge Queue path is not used. Instead, a dedicated GitHub App is the only actor allowed to update `main` through a pull request:

1. A new, separate ruleset targets only `refs/heads/main` and contains an `update` rule. Its only bypass actor, added after App creation, is the dedicated GitHub App integration with `bypass_mode: pull_request`. No human or other app is added.
2. That App bypasses only the new update-restriction ruleset. The existing active ruleset remains unchanged, has no bypass actors, and continues to enforce its checks and other protections.
3. The App has only the repository permissions needed for this workflow: Contents write (required by GitHub's PR merge endpoint) and Commit statuses write. It is installed only on this repository. The App's private key is held in the protected Environment and never passed to child processes.
4. A maintainer manually dispatches `.github/workflows/peos-protected-admission.yml` on `main`, selects `verify-only` or `merge`, and approves the protected Environment. The workflow checks out the trusted workflow revision, never checks out or executes candidate PR code, and reads evidence using the read-only Actions token.
5. The controller revalidates the exact PR #38 profile, main/head/merge/source SHAs, successful non-skipped E2E/custody jobs, fingerprints, and the 60-minute expiry. It also requires the latest `foundation` and `infrastructure-tooling` check runs from `.github/workflows/domain-ci.yml` to be completed successfully on the exact PR head, from GitHub Actions integration 15368; missing, skipped, stale-attempt, wrong-workflow, or mismatched-SHA checks are rejected. It publishes `peos-protected-admission` from the dedicated App against the exact PR head SHA.
6. In `merge` mode, it re-reads main and the PR immediately before calling GitHub's merge endpoint with the expected head SHA. If evidence is stale, a SHA changed, the App is unavailable, or GitHub rejects the merge, the controller fails closed. After a successful merge response, it reads the PR back and confirms closed/merged state and the exact merge commit SHA. Direct human merges remain blocked by the separate update rule.

The controller has no scheduled or pull-request trigger. A successful `verify-only` run does not authorize a manual merge; only a fresh `merge` dispatch re-verifies and performs the merge. A stale success status cannot be used by a human because the App-only update rule blocks direct updates to main.

## App and Environment setup required

Create a dedicated GitHub App installed only on `alexoaraujo/sistema-agenciador` with:
- Repository permission: Contents — Read and write.
- Repository permission: Commit statuses — Read and write.
- Metadata — Read-only.
- No other permissions.

Configure Environment `AGENCY-Protected-Admission-Publisher`, restricted to `main`, with the maintainer as required reviewer. Because this is a single-maintainer repository, prevent-self-review must be disabled for this Environment so the maintainer can approve their own controlled dispatch.

Environment variables (existing Environment `AGENCY-Protected-Admission-Publisher`):
- `PEOS_ADMISSION_APP_ID`
- `PEOS_ADMISSION_INSTALLATION_ID`
- `PEOS_ADMISSION_PROFILE_JSON`

Environment secret:
- `PEOS_ADMISSION_APP_PRIVATE_KEY`

The profile JSON contains only PR number, main/head/merge/source SHAs, and E2E/custody run IDs; it contains no credentials. Current supported profile: PR #38 only.

## Ruleset migration sequence

1. Import `docs/peos/protected-admission-controller-ruleset.json` with enforcement disabled and an empty bypass list. This import alone blocks nobody; the App actor must be added before activation.
2. Create/install the dedicated App. Add only that App as an Integration bypass actor on the new update rule, with `pull_request` mode. Do not add the App to ruleset 28348279.
3. Configure the Environment and App secrets/variables. Run `verify-only` and inspect evidence and status readback. Do not merge.
4. Validate a controlled merge on a disposable test branch/ruleset before targeting main. Confirm that a human direct update is blocked and the App can update only through a PR while the original ruleset remains enforced.
5. Only after the live positive/negative tests pass, activate the App-only update rule. Then replace only legacy `auth0-neon-e2e` in ruleset 28348279 with `peos-protected-admission`, bound to the App's integration ID. Preserve `foundation`, `infrastructure-tooling`, strict checks, review-thread resolution, code quality, deletion, non-fast-forward and zero bypass actors in the original ruleset.
6. Re-read both rulesets and prove the original protection set is unchanged except for the single intended context replacement.

The App is installed on this repository and the existing Publisher Environment contains the private-key secret and App ID variable. Readback showed that `PEOS_ADMISSION_INSTALLATION_ID` is not yet set to the numeric installation ID `189638645`, required reviewers are not configured, `PEOS_ADMISSION_PROFILE_JSON` still contains a placeholder rather than a JSON profile, and the App currently has Metadata read plus Commit statuses read/write only; Contents write is not yet granted. The App-only update rule is not active. The current controller code is not live-attested. PR #53 remains Draft; PR #38 remains HOLD; Production is untouched.

## Current PR38 evidence readback — 2026-12-06

Main is `87d8e8650e00f7fa2e56e95bbb5ceb1f4a440393`; PR #38 remains open on head `91fdf0a54d9bc0eadd09ded5ea21dd3d6a66f44c` with merge ref `907efe8ed0a025c9839bdaa0e3f1150b34f5338b`. The latest `foundation` and `infrastructure-tooling` checks on that exact head are successful, from `.github/workflows/domain-ci.yml`, integration 15368, and the controller binds their check-run IDs to the matching workflow run and attempt.

The previously recorded E2E run `47569776415` completed at `2026-12-05T21:21:01Z`; custody run `47594057931` completed at `2026-12-06T01:46:06Z`. Both are older than the 60-minute evidence lifetime at this readback and must be regenerated under their protected Environments. They are intentionally rejected by the controller. No new E2E or custody dispatch was initiated because those Environments require maintainer approval.
