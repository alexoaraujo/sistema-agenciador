# P2 SDK and lockfile evidence — 2026-11-28

- Validated commit: `5f8245f7f82ccd25b4513a813e294c3dc170eb7c`.
- GitHub Actions run `46115414564`: success, including candidate generation, npm ci, SDK imports, tests, typecheck, CLI binaries, Next.js build and HTTP 503 without configuration.
- Artifact `15251456499`: `package-lock-candidate`, ZIP 72437 bytes, SHA256 `56fa33fc90c29ca4e20db152d6ee01483e1f5fecddacdd5d02515a2dbf1d4251`. Downloaded bytes match reported digest.
- Extracted package-lock.json: 369244 bytes, SHA256 `a46d14c44d1094fbb775d8743383191acddc59e29b8ceb4c41e11fed673f41a3`, lockfileVersion 3, 715 package records including root. All resolved URLs inspected use registry.npmjs.org; no resolved entry without integrity. This is not a vulnerability audit. Lockfile not yet committed; do not claim reproducibility across future resolutions until it is.
- Neon validation branch `br-damp-bar-b60ylf1z`: observed four explicit membership edges, all ADMIN=false, INHERIT=false, SET=true. Runtime login still reports authentication_method=no_login; no independent connection verified.
- Vercel DATABASE_URL remains encrypted, Preview only, git branch feat/p0-domain-foundation; credential is blocked and not operational.
- Auth0 E2E and Production remain HOLD. No privilege escalation or Production changes.
