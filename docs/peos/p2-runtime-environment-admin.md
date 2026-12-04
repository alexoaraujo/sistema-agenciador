# P2 runtime Environment administration

Run locally with gh authenticated as alexoaraujo, Python 3 and an interactive terminal. The helper is specific to github.com/alexoaraujo/sistema-agenciador and AGENCY-P2-Runtime-Preflight. It never dispatches a workflow or changes Neon. Run selftest then plan. Supply a currently valid branch, endpoint, direct host and UTC expiry; never reuse expired leases. Example command (replace each placeholder with attested current values):

```bash
python3 scripts/admin/agency-p2-runtime-environment.py apply \
  --branch BRANCH_ID --endpoint ENDPOINT_ID \
  --host DIRECT_HOST --expires UTC_EXPIRY
```

Hidden prompts request a dedicated metadata token and the direct runtime URL. The metadata token must have the narrowest available authorization; a successful GET is not proof of token scope. The helper verifies branch/endpoint metadata and URL syntax, asks for explicit confirmation, sets main-only typed branch policy, exactly one reviewer alexoaraujo, self-review permitted for sole maintainer, no administrator bypass. It reads protection back before writing credentials, uses stdin for both secrets and explicitly binds all GitHub CLI writes to the intended repository. Both secrets are replaced, not silently preserved. Any failure may leave partial administrative changes; inspect using verify and do not dispatch until readback passes. Verify checks policy, exact four variable values, and secret names only; it cannot read GitHub secret values or establish TLS.

No bypass, production changes, or merge. The trusted runtime executor is now present on main; PR #4 remains a non-integrated custody reference and must not be merged independently. This is an operator-local helper in Draft PR #4; CI runs only its synthetic selftest. A separate review/integration decision is required.


## Expired lease and connection-string handling (2026-12-01)

The previous lease \`br-late-block-b6jh2x8z\` expired and Neon returned branch-not-found. Its expiry was \`2026-11-30T21:00:00Z\`; do not reuse its values. Fresh disposable validation branch: \`br-autumn-sun-b60f5nqv\`; endpoint \`ep-proud-sound-b6zheovc\`; direct host \`ep-proud-sound-b6zheovc.c-2.sa-east-1.aws.neon.tech\`; expiry \`2026-12-01T21:00:00Z\`. Seven migrations were applied with manifest hashes verified in the isolated branch; runtime login was initialized with server-generated random password. No owner membership, no direct table DML, all ten tables FORCE RLS, migration history hidden; identities, freights and audit events remain empty.

The Neon connector's connection-string retrieval returns a pooled host and \`sslmode=require\`, even when a compute id is supplied. The operator-local helper (not the protected executor) accepts the hidden pooled or direct Neon URL, validates role/database/host/query parameters, then rewrites only the known pooler hostname to the metadata-attested direct host and enforces \`sslmode=verify-full&channel_binding=require\`. No URL or password is printed. The helper's selftest exercises this conversion.

Failure diagnostics now include a sanitized stage and code. \`partial_changes=not_started\` means no GitHub Environment write began; \`possible\` requires a GitHub Environment readback before retry. The expired lease is rejected before any GitHub API call.

Do not execute the helper with the old branch. New values must be supplied to \`apply\`; the metadata token remains a separately supplied, narrowly scoped secret. The new lease expires at 2026-12-01T21:00:00Z. Direct TLS remains unproven until the protected runner's libpq probe succeeds.
