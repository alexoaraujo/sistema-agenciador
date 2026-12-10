# PEOS Publisher V4 — isolated validation candidate

- Base branch: `development`
- Base SHA: `3c1f47ec6e1572733f89cda550f44db18b77d26b`
- Candidate branch: `audit/peos-publisher-v4-pg19-20261210`
- Package archive SHA-256: `48e91b2b72aac1e6fd441b0392239e3863d2d5cbda25fabc5a14ce8f63514c08`
- Runtime target: Node.js 26 and PostgreSQL 19.
- Local evidence: Node.js 22.16.0, 222/222 tests; package SHA256SUMS and shell syntax checks passed. This is not evidence of Node 26 or PostgreSQL 19 execution.
- Automated evidence: `.github/workflows/peos-publisher-postgres19.yml` runs Node 26 tests and a disposable real PostgreSQL 19 smoke/concurrency suite on pull requests to `development`.

## Vercel Hobby limitation and safe fallback

The Vercel API rejected the native environment-scoped Deployment Sources policy for both linked projects with `403 pro_plan_required`: that feature requires Pro or Enterprise. No Vercel project settings, secrets, domains, or Production settings were changed.

For this candidate, the repository-level `vercel.json` uses `git.deploymentEnabled` minimatch rules: `**` is disabled, the exact candidate branch is explicitly disabled, and `main` is explicitly enabled. The existing `ignoreCommand` is preserved. Both Vercel projects are linked to this repository, so the same branch configuration applies. This prevents Git-triggered automatic deployments for the candidate and other branches that use this config, while leaving the `main` branch rule explicitly enabled. It is a version-controlled fallback, not an administrative project-wide policy: already-open branches with older `vercel.json` files are not retroactively changed.

The main branch's own configuration is untouched. Production remains HOLD. The guard does not disable Vercel REST API deployments.

## Package transport

The immutable `peos-publisher-v4.tar.xz` archive is transported as ordered base64 parts under `.github/peos-publisher-v4-transfer/`. The workflow concatenates the parts, verifies the archive SHA-256, extracts it, verifies the package's internal `SHA256SUMS`, and only then executes tests.

No merge, Production deployment, live Auth0 test, Neon lease extension, or destructive database operation is authorized by this candidate.
