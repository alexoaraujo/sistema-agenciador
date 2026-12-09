# Prepromotion identity contract (offline only)

This stage deliberately does not modify the main-only postmerge controller, the publisher, environment bindings, or required checks. It does not attest operational admission.

A future trusted controller must obtain the exact repository refs, promotion PR, candidate and prospective merge commits, and immutable Vercel deployment by authenticated readback. The candidate is the permanent preview head, not the current main. Require two ordered merge parents and an identical candidate/merge tree before relying on a candidate deployment. Re-read all mutable refs and deployment metadata before publishing evidence; a changed identity invalidates the result. A merge method or actual merge resulting in a different identity requires applicable postmerge validation.

Separate future gates: current protected workflow identity and latest attempts; exact Preview alias and immutable origin; exclusive scoped variables; Neon project/branch/endpoint/lease and schema; Auth0 issuer/client/owner/nonowner and five API checks; custody/restore evidence where required; fresh timestamps; trusted status publisher with protected Environment. Missing, stale, skipped, failed or mismatched evidence must remain HOLD. No selftest or identity-only result is an operational PASS. No Production changes authorized.

The identity contract consumes the direct Vercel REST deployment shape (`projectId`); a future authenticated adapter must validate and normalize any provider wrapper separately. The immutable hostname is restricted to the dedicated project/account pattern; a second trusted lookup by hostname and exact alias verification remain required before operational attestation.
