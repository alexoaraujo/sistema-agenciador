# P2 runtime Environment administration

Run locally with gh authenticated as alexoaraujo, Python 3 and an interactive terminal. The helper is specific to github.com/alexoaraujo/sistema-agenciador and AGENCY-P2-Runtime-Preflight. It never dispatches a workflow or changes Neon. Run selftest then plan. Supply a currently valid branch, endpoint, direct host and UTC expiry; never reuse expired leases. Example command (replace each placeholder with attested current values):

```bash
python3 scripts/admin/agency-p2-runtime-environment.py apply \
  --branch BRANCH_ID --endpoint ENDPOINT_ID \
  --host DIRECT_HOST --expires UTC_EXPIRY
```

Hidden prompts request a dedicated metadata token and the direct runtime URL. The metadata token must have the narrowest available authorization; a successful GET is not proof of token scope. The helper verifies branch/endpoint metadata and URL syntax, asks for explicit confirmation, sets main-only typed branch policy, exactly one reviewer alexoaraujo, self-review permitted for sole maintainer, no administrator bypass. It reads protection back before writing credentials, uses stdin for both secrets and explicitly binds all GitHub CLI writes to the intended repository. Both secrets are replaced, not silently preserved. Any failure may leave partial administrative changes; inspect using verify and do not dispatch until readback passes. Verify checks policy, exact four variable values, and secret names only; it cannot read GitHub secret values or establish TLS.

No bypass, production changes, or merge. Main still lacks the trusted executor; integration requires existing genuine required checks. This is an operator-local helper in Draft PR #4; CI runs only its synthetic selftest. A separate review/integration decision is required.
