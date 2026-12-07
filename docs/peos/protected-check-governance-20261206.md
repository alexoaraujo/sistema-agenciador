# PEOS — staged required-check governance

Status: draft, read-only evidence verification. No ruleset or merge authorization.

## Observed defect
Ruleset 28348279 requires foundation, infrastructure-tooling and auth0-neon-e2e. The runtime workflow duplicates the first two and emits the last as a conditional infrastructure scope guard. GitHub can treat skipped jobs as successful for required status checks. Protected E2E is a separate main-only dispatch and does not automatically attest the PR check context.

## First phase: independent evidence verifier
`scripts/validation/peos-protected-evidence.mjs` requires Node 26 and an authenticated GitHub CLI with read access to Actions logs. It does not write status checks, change environments, dispatch runs, or reveal raw logs. It rejects wrong repository, workflow, main/head/merge/parents, non-success or missing jobs, mismatched run attempts, missing evidence markers, different ciphertext fingerprints and mismatched 0001–0008 migration blobs plus manifest. It does not establish current Neon cleanup, CIMD, current Vercel bindings, full semantic review, or release authorization. It trusts the reviewed executor at the explicit main SHA and GitHub's job logs. It is profile-specific to PR38, not a general release gate.

Run:
```sh
node scripts/validation/peos-protected-evidence.mjs selftest
node scripts/validation/peos-protected-evidence.mjs verify 38 87d8e8650e00f7fa2e56e95bbb5ceb1f4a440393 91fdf0a54d9bc0eadd09ded5ea21dd3d6a66f44c 907efe8ed0a025c9839bdaa0e3f1150b34f5338b 935418a955b480126b80fc4d0b66b684bb00dcc0 47569776415 47594057931
```

Expected: PASS_PROTECTED_EVIDENCE_ONLY; admission NOT_ATTESTED. Verification of logs can fail if retention expires or access is unavailable. Test of verifier logic against connector API responses/logs and 17 negative synthetic cases succeeded; the GitHub CLI wrapper and CI still need validation.

## Second phase: migrate without weakening protection
1. Review and test the verifier; pin a trusted implementation on the protected branch. Define an always-reporting, fail-closed admission mechanism that reads only trusted workflow evidence, never executes candidate code with elevated privileges, and binds exact base/head/merge/run attempt. Do not accept a PR-supplied status or a skipped job as proof.
2. Use unique names for application foundation, infrastructure audit, infrastructure scope, and protected live admission. Explicitly distinguish infrastructure-only scope from operational candidates; do not treat scope as E2E.
3. Prove new checks report on the intended SHA and fail on stale or missing evidence. Review how changing main or PR head invalidates current attestations and requires new evidence.
4. Only after new contexts are proven, obtain explicit authorization for ruleset transition. Add new requirements before retiring legacy ones, preserving no bypass, strict checks, review-thread resolution and deletion/force-push protections. Do not merge this draft or #38 automatically.
5. Repeat protected tests for the changed exact candidate and validate post-merge CI. Production stays HOLD.

Issue #51 tracks cleanup and residual audit. No claim of completed governance migration.

## Manifest admission (additive proposal)
The old `hashFiles` condition silently skipped missing manifests. The binding job now classifies the committed tree and, for PR/push, the baseline. Only the explicitly constrained infrastructure tree may report `INFRASTRUCTURE_ONLY_NO_MIGRATION_ATTESTATION`. Any operational tree or known operational branch requires the exact 0001–0008 manifest, expected hashes and actual SQL blob bytes, with duplicate keys, nonregular blobs, path escapes and extra migrations rejected. Protected dispatch checks the fetched exact candidate merge SHA using the main checkout verifier before loading protected credentials, without checking out or executing candidate code. Historical PRs #12/#32 have only 0001–0007: the new protected gate intentionally rejects those legacy profiles, not a retroactive invalidation of historical runs. Do not run the old candidates as current 0008 releases. The PR selftest is credential-free, not release approval. Main/ruleset and #38 are unchanged; adoption requires separate review, integration authorization and fresh exact-SHA evidence.

## Exact administrative proposal checks
The legacy foundation and infrastructure-tooling jobs now run for this exact governance proposal with a five-file scope allowlist. The separate peos-governance-infrastructure-scope check binds the merge parents to the PR event and compares the exact changed path set. The selftest runs only on PR events to avoid duplicate push/PR contexts. The legacy auth0-neon-e2e context intentionally remains conditional/skipped for this administrative PR; the new scope result is not a live E2E or release authorization. Required-check migration still needs explicit authorization and a trusted operational evidence publisher. No ruleset is modified by this proposal.
