# Administrative tooling

Isolated npm project. Never install or execute these tools with privileged credentials while its audit job fails. No administrative SDKs or CLI packages belong in the Next.js application dependency tree. The two lockfiles preserve the previously resolved package versions; their partition must pass Node 26 CI. Both jobs must pass before merging. No force audit fixes or audit exclusions.
