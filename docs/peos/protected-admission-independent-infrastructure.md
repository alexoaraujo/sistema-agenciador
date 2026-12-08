# PEOS independent protected-admission infrastructure

## Scope

This change is an infrastructure-only preparation based directly on the reviewed
main commit 65e5d6469419d5a367868ae2f81dcdc74ba44d18.
It changes only the existing protected-admission workflow and adds its offline
contract test and this record.

It deliberately excludes application routes, Auth0 behavior, database bindings,
Neon provisioning, Vercel project/runtime bindings, and all functional changes
from PR #58 or PR #62. It does not reuse either PR's synthetic merge ref.

## Execution boundary

- pull_request runs only a credential-free contract job.
- The contract job has contents: read, no GitHub Environment, and no vars or
  secrets bindings.
- The publisher job depends on the contract job and remains eligible only for
  workflow_dispatch on this repository's main.
- The publisher continues to require the native
  AGENCY-Protected-Admission-Publisher Environment.
- The only accepted mode remains verify-only.
- The GitHub App installation token remains limited to commit-status write;
  it does not receive Contents write or pull-request merge capability.
- The only published context remains
  peos-protected-admission-staging, never the final
  peos-protected-admission context.

## Offline verification

The contract test executes the existing publisher and evidence verifiers'
synthetic selftests with GitHub and App credentials removed from the child
process. It also asserts that the PR contract job cannot load protected
variables or secrets and that the publisher remains main-only and staging-only.

The repository's existing Workflow Lint and Foundation CI workflows provide
the independent actionlint, full test suite, typecheck, and build checks on
the new PR.

## Vercel integration side effect

This PR does not call the Vercel deployment API or change Vercel project
settings. The repository's linked Vercel Git integration can nevertheless
create an automatic Preview deployment for a pull request. The first PR
revision produced a READY Preview on the original sistema-agenciador project
(project prj_3vdcS8oG8Hp0UGdbFt6fgWbbeiEP), for branch
audit/peos-admission-infrastructure-20261208 and commit
ee74380c3c6ce8d2cc38824e4f0d0e4f1be28bca. That deployment is not the isolated
P2 project, is not PEOS admission evidence, and must not be promoted.

No automatic P2 Preview was confirmed for this PR. The P2 project remains a
separate access/readback gate. Any automatic Preview side effect from the
GitHub integration must be treated as non-production and must never be
mistaken for the P2 deployment required by the PEOS workflow.

## Explicit non-goals and holds

This PR does not enable or modify any ruleset, publish a final admission status,
dispatch a live Neon probe, perform Auth0 E2E, explicitly create or mutate a
Vercel deployment, add environment variables, rotate credentials, delete
resources, or change Production.

The current peos-postmerge-preview branch remains associated with PR #64; this
PR does not repoint it or change any existing PR head. Vercel P2 configuration
and Preview reconciliation require a fresh successful project/deployment
readback before any mutation.

This preparation is not release authorization. Integration, main-only
dispatch, live E2E, and final PEOS certification remain separate gated steps.
