# Vercel build guard — permanent branch transition

This draft is scoped to development. It does not change dashboard settings, Production, or already-created deployments. Static Git configuration disables automatic development and main deployments in revisions containing the policy. The ignore step permits only the dedicated P2 project, exact repository, Preview target, and either the permanent preview branch with a branch-scoped PEOS_PREVIEW_BUILD_APPROVED_SHA or the legacy postmerge branch with its existing AGENCY_OPERATIONAL_APPROVED_SHA. Missing inputs skip builds. The original Vercel project is intentionally held by this guard pending isolation. Existing branches without this revision are not controlled by this code.

A repository-controlled ignore step is not a security boundary for untrusted source: project-side deployment restrictions, protection, credential scope, trusted approval and immutable deployment readback must be verified separately. Verify the dashboard setting and system environment availability, and never assume a successful build constitutes admission. Do not retire the temporary Preview until its evidence is preserved and the new contract is validated. Never promote Production from this change.

Before enabling the permanent preview: isolate credentials, validate Neon and Auth0 bindings, configure the explicit approved SHA, verify actual build behavior including denial cases, and run protected Probe/E2E.


## Retarget CI reconciliation

Run 48306994809 was created during retargeting and carried the old main base SHA in its pull_request payload. The ancestry guard correctly failed before manifest classification. Re-run via a new synchronize event after confirming the development base, keeping the existing first-parent assertion intact. Old run evidence is not reused for the new head.
