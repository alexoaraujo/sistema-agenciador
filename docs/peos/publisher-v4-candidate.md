# PEOS Publisher V4 — isolated validation candidate

- Base branch: `development`
- Base SHA: `3c1f47ec6e1572733f89cda550f44db18b77d26b`
- Candidate branch: `audit/peos-publisher-v4-pg19-20261210`
- Package seed archive SHA-256: `48e91b2b72aac1e6fd441b0392239e3863d2d5cbda25fabc5a14ce8f63514c08`
- Corrective patch: `.github/peos-publisher-v4-fixups.patch` plus `.github/peos-publisher-v4-concurrency-fence.patch` (both versioned on this candidate branch).
- Runtime target: Node.js 26 and PostgreSQL 19.
- Local evidence after patch: Node.js 22.16.0, 222/222 tests; package SHA256SUMS and shell syntax checks passed. This is not evidence of Node 26 or PostgreSQL 19 execution.
- First real CI attempt: Node 26 tests passed 222/222; PostgreSQL 19 role bootstrap, schema installation, privilege readback and journal tests passed. The concurrency harness returned `[0,3]`: one request was rejected and the winner received fence `3`. The harness incorrectly required fence `1`, although the fence is monotonic and earlier smoke fixtures had already consumed lower values. The patch now requires exactly one positive fence and one zero, then verifies exactly one `RESERVED` row. A fresh PostgreSQL 19 run is required.
- Other CI blockers: ShellCheck flagged the unqualified `*.test.mjs` glob; the workflow now uses `./*.test.mjs`. The B2 audit and related jobs detected four HIGH vulnerabilities in the previously pinned AWS CLI image. The candidate tested `amazon/aws-cli:2.43.5` and the scanner still found the same four HIGH findings. The references have now been moved to the Amazon-published `2.43.6` tag (reported as the current linux/amd64 tag by Docker Hub); CI must resolve and print its full immutable digest, then pin that digest before admission. The 2.43.6 scan has not yet passed.
- Automated evidence: `.github/workflows/peos-publisher-postgres19.yml` reassembles the seed archive, verifies its SHA-256, applies the corrective patch, checks the internal checksums, and runs Node 26 plus disposable PostgreSQL 19 smoke/concurrency tests.

## Vercel Hobby limitation and safe fallback

The Vercel API rejected the native environment-scoped Deployment Sources policy for both linked projects with `403 pro_plan_required`: that feature requires Pro or Enterprise.

A temporary project-level `commandForIgnoringBuildStep` update was tested, then both projects were restored to their previously recorded commands: the base project retains its Preview app/pages guard, and the P2 project retains its exact-SHA, repository-ID, Preview-branch approval gate. The API accepted both restorations. Readback confirmed both project identities, existing domain lists, and SSO deployment protection remained intact; the latest deployment records remained CANCELED. No persistent project-setting change remains.

Important precedence limitation: Vercel documents that a repository `vercel.json` `ignoreCommand` overrides the project-level Ignored Build Step. The current `main` and `preview` branch files still contain their older `ignoreCommand` and were not modified. Therefore the restored project-level commands do not replace those branch-level commands. The candidate branch's own `vercel.json` uses `git.deploymentEnabled` minimatch rules: `**` is disabled, the exact candidate branch is explicitly disabled, and `main` is explicitly enabled. This applies to candidate-branch Git deployments only. The first `*` rule failed to match the slash-containing branch and produced two canceled records; the corrected `**` rule produced no new Vercel deployment records for the corrected head.

The `main` and `preview` branch configurations still require separately authorized version-controlled corrections before claiming a global Preview Git-deployment guard. Production remains HOLD. The guard does not disable Vercel REST API deployments.

## Package transport

The immutable seed archive is transported as ordered base64 parts under `.github/peos-publisher-v4-transfer/`. The workflow applies `.github/peos-publisher-v4-fixups.patch` after extraction to correct the concurrency test fixture collision and README staging metadata, then verifies the package's internal `SHA256SUMS`.

No merge, Production deployment, live Auth0 test, Neon lease extension, destructive SQL, or changes to secrets are authorized by this candidate.
