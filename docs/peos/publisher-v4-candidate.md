# PEOS Publisher V4 — isolated validation candidate

- Base branch: `development`
- Base SHA: `3c1f47ec6e1572733f89cda550f44db18b77d26b`
- Candidate branch: `audit/peos-publisher-v4-pg19-20261210`
- Package seed archive SHA-256: `48e91b2b72aac1e6fd441b0392239e3863d2d5cbda25fabc5a14ce8f63514c08`
- Corrective patch SHA-256: `7a6a2703609cbfc04cc2820547065fcdf1ba705eaacc7ba66635c5e154e13f28`
- Runtime target: Node.js 26 and PostgreSQL 19.
- Local evidence after patch: Node.js 22.16.0, 222/222 tests; package SHA256SUMS and shell syntax checks passed. This is not evidence of Node 26 or PostgreSQL 19 execution.
- First real CI attempt: Node 26 tests passed 222/222; PostgreSQL 19 role bootstrap, schema installation, privilege readback and journal tests passed. The concurrency harness failed because its two authorization digests collided with fixtures from the preceding smoke suite. The patch assigns distinct digests and updates internal checksums; a fresh PostgreSQL 19 run is required.
- Automated evidence: `.github/workflows/peos-publisher-postgres19.yml` reassembles the seed archive, verifies its SHA-256, applies the corrective patch, checks the internal checksums, and runs Node 26 plus disposable PostgreSQL 19 smoke/concurrency tests.

## Vercel Hobby limitation and safe fallback

The Vercel API rejected the native environment-scoped Deployment Sources policy for both linked projects with `403 pro_plan_required`: that feature requires Pro or Enterprise. No Vercel project settings, secrets, domains, or Production settings were changed.

For this candidate, the repository-level `vercel.json` uses `git.deploymentEnabled` minimatch rules: `**` is disabled, the exact candidate branch is explicitly disabled, and `main` is explicitly enabled. The existing `ignoreCommand` is preserved. Both Vercel projects are linked to this repository, so the same branch configuration applies. The first `*` rule failed to match the slash-containing branch and produced two canceled records; the corrected `**` rule produced no new Vercel deployment records for the corrected head. This is a version-controlled fallback, not an administrative project-wide policy: already-open branches with older `vercel.json` files are not retroactively changed.

The main branch's own configuration is untouched. Production remains HOLD. The guard does not disable Vercel REST API deployments.

## Package transport

The immutable seed archive is transported as ordered base64 parts under `.github/peos-publisher-v4-transfer/`. The workflow applies `.github/peos-publisher-v4-fixups.patch` after extraction to correct the concurrency test fixture collision and README staging metadata, then verifies the package's internal `SHA256SUMS`.

No merge, Production deployment, live Auth0 test, Neon lease extension, destructive SQL, or changes to secrets are authorized by this candidate.
