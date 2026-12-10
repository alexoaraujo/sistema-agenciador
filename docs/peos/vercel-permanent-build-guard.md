# Vercel build policy for development

This candidate reconciles the P2 checks from PR #93 with the stricter policy on development.
It leaves the principal project blocked. It applies only to revisions containing this configuration.

## Decision

- Git deployment is disabled for main, development and the two review branches named in vercel.json.
- The command skips every project except the dedicated P2 project. Both environment fields must equal
  preview. The provider, repository ID, owner, slug and literal preview branch must match.
- PEOS_PREVIEW_BUILD_APPROVED_SHA must be scoped to that branch in Preview and equal the full,
  lowercase hexadecimal commit SHA. The script can check equality only. Verify scope separately
  in the project inventory. AGENCY_OPERATIONAL_APPROVED_SHA cannot substitute for build approval.
- The historical postmerge branch is ineligible even if its old approval still matches. Keep existing
  deployments, evidence and credentials intact pending a separate retirement decision.

The helper prints build only on acceptance. The command in vercel.json requires successful execution
and that exact result, then returns 1 to continue. Helper failure or rejection returns 0 to skip.
Run `node --test test/vercel-ignore-build-step.test.mjs` to exercise the actual configured command.

## Remaining controls

A different revision can supply a different ignore command. Check publication rights, automation,
redeploy paths and secret scope outside the checkout. Verify system metadata during a real authorized
build, including rejection cases. Read back the immutable deployment and alias before admission.
Preserve the operational hold pending Neon and Auth0 validation, protected Probe and E2E.
This change grants no temporal authorization or Production promotion.

## Historical retarget CI reconciliation

Run 48306994809 was created during retargeting and carried the old main base SHA in its pull_request payload. The ancestry guard correctly failed before manifest classification. Re-run via a new synchronize event after confirming the development base, keeping the existing first-parent assertion intact. Old run evidence is not reused for the new head.
