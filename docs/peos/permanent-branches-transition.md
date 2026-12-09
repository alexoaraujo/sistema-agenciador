# Permanent branches — staged PEOS transition

Baseline reviewed: `9bcbfaa9e6d533157d86c74b9fe4665c5bb51204` (main, preview, development).

## Stage 1: credential-free CI

- Feature branches target `development`; reviewed candidates advance through PRs to `preview`.
- Foundation and infrastructure-tooling checks remain required on both permanent branches; push CI is enabled on both. Workflow lint also runs on push. Existing legacy E2E conditions and main protection remain unchanged.
- No production deployment or environment mutation is authorized by this change.

## Stage 2: separate admission profiles (HOLD)

The current main-only postmerge profile requires exact equality of main, reviewed SHA, Preview branch and immutable deployment. Do not replace the temporary branch string blindly: a pre-promotion candidate in `preview` can legitimately differ from main. Keep the existing postmerge branch and bindings until a separate, reviewed migration is proven. A candidate profile must pin candidate SHA, prospective merge identity, Vercel project/branch/deployment, protected dispatch controller, database branch/endpoint/lease and Auth0 scope; reject absent, skipped, expired or mismatched evidence. Keep postmerge and prepromotion evidence distinct. A changed merge SHA requires new applicable evidence.

## Stage 3: isolated runtime (HOLD)

Inventory Vercel branch-specific and generic Preview variables by name and scope, not secret values. Confirm no production database or credentials are inherited. Provision isolated Neon and Auth0 bindings, verify the actual alias and immutable READY deployment, then run protected Probe and live E2E. Do not enable operational APIs before isolation and lease checks. Preserve historical deployments and branches until evidence is retained and cleanup authorized.

## Stage 4: promotion (HOLD)

No promotion to main until explicit authorization and valid protected evidence. Preserve protect-main and existing open PRs. On Vercel Hobby, use local Development or a separately isolated project for a deployed development branch; the native Development environment is not a dedicated Git branch deployment environment.
