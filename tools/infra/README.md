# Administrative tooling

This isolated npm project intentionally uses only `@neon/sdk` and `@vercel/sdk`, with a tracked lockfile. Neon and Vercel CLI packages are excluded because their previous dependency trees failed security audits. Do not reinstall them until a separately reviewed, audited candidate is available. Both CI jobs must pass before merging. Administrative credentials must never enter the application runtime, untrusted PR jobs, source control or logs. No forced audit fixes, exclusions or privilege escalation.
