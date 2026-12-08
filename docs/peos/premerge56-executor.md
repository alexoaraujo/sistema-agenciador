# Isolated Preview for the PR 56 pre-merge check

The trusted runner checks out the reviewed main commit only. Its browser harness
stays on main. It never runs candidate scripts with protected credentials.

## Reconcile the candidate

The manifest pins the 15 changed regular files between main
`65e5d6469419d5a367868ae2f81dcdc74ba44d18` and PR 58
`1d7af21ad116ff8e833f243cc9c0273abde832a2`, which includes PR 56
`37d26f9e5449576e6717e919bbaab11dfbba311f`. The existing PR 56 head
and the stacked PR 58 merge ref are both ineligible for dispatch.

1. Review and authorize the controller separately. Keep the rulesets and
   Production unchanged. A successful offline contract does not authorize a merge.
2. After installation, reconcile the PR 56 branch with the pinned PR 58 commit
   and current main, preserving both histories. Before publishing, compare
   every path, mode and blob with the manifest applied to that main. Preserve
   the controller files and branch exclusions from main. Stop on any drift.
3. Keep PR 56 in draft. Obtain fresh CI and review for the new head. Verify the
   synthetic merge parents in order (main, candidate), its tree and all refs.
   Record the exact main, head, merge and tree SHAs. Refresh approvals after drift.

## Isolate the deployment

Use only Vercel project `prj_I7D83LpNZQRk3i2ljbeiCFNqTCkx` in team
`team_oZwyOnhX8Gfx4JNflFubUelo`. Automatic Git builds are disabled by name
in vercel.json for the controller, PR 56 and dedicated Preview branches.
This applies to linked projects. Verify it before pushing further updates.
Create the reviewed Preview explicitly in P2 with Git metadata. Keep the
original project, its variables and its deployments untouched.

Before provisioning, check inherited variables, Git settings, deployment
protection and lease capacity. Use only the disposable runtime database
and scoped application credentials. Keep the API disabled until ready.
Pin `peos-postmerge-preview` to the exact synthetic merge. Verify the actual
alias equals the protected APP_BASE_URL and the exact P2 hostname in
premerge56-binding.mjs. If the generated alias differs, stop for review.
The controller checks the alias list and resolves both hostnames to the
same READY deployment before and after the browser run. Only its immutable
origin receives browser traffic. Register exact callback, logout and web
origins as needed, then retire temporary entries after testing.

Restrict the temporary GitHub Actions OIDC trust to Preview, this repository,
main and workflow name `PEOS trusted premerge PR56 (E2E only, not admission)`.
Use audience `https://github.com/alexoaraujo`. The separate post-merge rule
does not grant this access. Remove temporary trust when the pre-merge check ends.

## Protected dispatch

Verify AGENCY-P2-PreMerge-E2E-PR56 allows only main, requires alexoaraujo,
permits sole-maintainer self-review and disables administrator bypass.
Bind these variables after checking the new resources.

- AGENCY_E2E_MAIN_SHA, AGENCY_E2E_HEAD_SHA, AGENCY_E2E_APPROVED_SHA (merge)
- AGENCY_E2E_DEPLOYMENT_ID, APP_BASE_URL (branch alias)
- AGENCY_P2_BRANCH_ID, AGENCY_P2_ENDPOINT_ID, AGENCY_P2_DB_HOST, AGENCY_P2_LEASE_EXPIRES_AT

The six secrets are VERCEL_READ_TOKEN, AGENCY_P2_NEON_METADATA_TOKEN,
AUTH0_OWNER_USERNAME, AUTH0_OWNER_PASSWORD, AUTH0_E2E_MGMT_CLIENT_ID and
AUTH0_E2E_MGMT_CLIENT_SECRET. Keep Publisher and B2 credentials separate.
Approve only the verified run. A successful pre-merge browser run covers
E2E only. Post-merge evidence, custody, probes, cleanup and release decisions
remain independent. Preserve HOLD on missing, skipped, stale or mismatched evidence.
