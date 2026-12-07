# PEOS protected admission — staged verification, 2026-12-07

This revision preserves the reviewed evidence verifier and required-workflow checks, but deliberately disables the proposed merge controller until its live trust boundary is proven. The prior controller design and implementation remain in Git history at e576a17a1059387a953c3be9639ada8c06ee1431. This is not approval to activate any ruleset or merge any PR.

## Current executable behavior
- Only explicit workflow_dispatch on the same repository's main is eligible before the protected Environment is requested.
- Checkout is the immutable dispatch SHA, and workflow SHA, checkout, dispatch SHA and current main must agree.
- The sole allowed mode is verify-only; merge is rejected before any API calls or token minting.
- The installation token requests Commit statuses write only. No Contents write is requested; no merge endpoint exists in the executable publisher.
- Only peos-protected-admission-staging is published, never peos-protected-admission. The status creation response is validated by id, then the combined status endpoint is read back on the exact head SHA and the latest staging status must match that id and its metadata. The creation response does not provide a top-level SHA.
- Existing 60-minute freshness, protected job identities, required-workflow and run-attempt checks remain in place. The profile is restricted to PR38; no candidate code is executed.

## Administrative prerequisites
The previous documentation reported an installed App, App ID/private-key secret, missing or incorrect installation ID (189638645), placeholder profile JSON, and missing required reviewer. These are historical observations, not fresh administrative attestation. Configure the Publisher Environment main-only, required maintainer reviewer, no administrator bypass, and retain the App's current status-only permission during staging. Do not disclose keys. Set a profile only with fresh exact-SHA evidence. Current historical runs 47569776415 and 47594057931 are expired under the proposed 60-minute policy.

## Merge-boundary blocker
The existing protect-main ruleset 28348279 is active; staging ruleset 28863185 is disabled. The separate controller ruleset JSON remains disabled with no bypass actor. A proposed App-only update rule and Contents-write permission must not be activated until a disposable-repository test proves direct human merges fail, App PR-only update restriction works, existing protections remain enforced, and base/head/merge/freshness are preserved at the actual integration boundary. GitHub's REST merge SHA parameter protects the PR head, not an independently supplied base SHA; a pre-merge read alone is not atomic base or expiry enforcement. The controller also needs an administrative bootstrap profile for future PRs other than #38. Neither an expired success status nor verify-only result is an admission.

On 2026-12-07 direct Neon reads confirmed HTTP 404 for old runtime, source and restore branches and their endpoints. This is historical cleanup evidence, not proof for a new runtime/custody lease. Main, #38, Production and the original ruleset are not modified. Repeat protected runs only after the admission policy and protected infrastructure are ready. Revalidate CIMD and residual Preview dependencies independently.

Previous proposed App-only merge controller architecture and administrative migration sequence are preserved in Git commit e576a17a1059387a953c3be9639ada8c06ee1431; no permission escalation, ruleset activation or live merge is performed in this revision.