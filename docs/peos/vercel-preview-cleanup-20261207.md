# Vercel Preview deployment cleanup audit — 2026-12-07

## Scope

Repository: `alexoaraujo/sistema-agenciador`  
Vercel project: `sistema-agenciador`  
Project ID: `prj_3vdcS8oG8Hp0UGdbFt6fgWbbeiEP`  
Vercel team: `team_oZwyOnhX8Gfx4JNflFubUelo`

This record documents only the four Preview deployment removals explicitly authorized by the maintainer. No project, environment variable, domain, ruleset, canceled deployment, or Production resource was intentionally modified.

## Removal evidence

The maintainer executed `vercel remove <deployment-id> --scope aoa4 --yes` for each of the four IDs. The CLI returned `Success! Removed 1 deployment` for all four:

| Deployment ID | CLI result | Independent readback |
| --- | --- | --- |
| `dpl_BHmJZAcUXdeHABbKQSdU1j7CwEYz` | Success | Vercel deployment lookup returned HTTP 404 `not_found` |
| `dpl_76zugXx1V6YkQ9ZQPYmLTdFTrezh` | Success | Vercel deployment lookup returned HTTP 404 `not_found` |
| `dpl_5fYdy8hsmE4WneZRxqguTemntV6T` | Success | Vercel deployment lookup returned HTTP 404 `not_found` |
| `dpl_EMmuDgjmxatqhBToxiVTsiU6bKUK` | Success | Vercel deployment lookup returned HTTP 404 `not_found` |

The CLI emitted a deprecation warning for `--yes`; it did not prevent any removal. Future CLI removals should use `--confirm-name`.

## Read-only reconciliation

- The original Vercel project still resolves as `sistema-agenciador` with the same project ID and team.
- Environment-variable inventory returned **49 records**. All 49 have target `preview`; no record in this inventory targets `production`. Values were not decrypted or recorded.
- Production deployment inventory returned 40 records: 37 `CANCELED`, one `READY`, and two `ERROR`.
- The existing READY Production deployment is `dpl_GrjvxC9ZY1YW7jrcdPXEQoZkKT4Q`, with target `production` and rollback-candidate status true.
- Readback of that READY Production deployment showed the stable aliases `sistema-agenciador.vercel.app` and `sistema-agenciador-aoa4.vercel.app` still assigned, plus the existing Git branch alias `sistema-agenciador-git-feat-p0-domain-foundation-aoa4.vercel.app`.
- The complete Preview deployment inventory was paginated across six pages at the pre-update audit snapshot: **518 records** total, comprising **260 READY**, **227 CANCELED**, and **31 ERROR**. This snapshot includes two READY Preview deployments created by the first two commits of this audit PR:
  - `dpl_8n9SdQRZYx6esoSAjcfZa6BE4KQh` — `sistema-agenciador-765jaxpmz-aoa4.vercel.app`, commit `999c8f638eaf181124c977e5c083f7193afc9c6f`.
  - `dpl_D2h2VaZeGjJPb18wf6FVJHUs3hck` — `sistema-agenciador-o85wh5rqw-aoa4.vercel.app`, commit `d56aafe7000294672b29f65b8e059fcd30c4f74b`.
  The four individually checked removed IDs are not retrievable (404). This is a point-in-time snapshot; any later documentation commit may create another Preview deployment, which is recorded separately in the PR conversation.
- No ruleset or GitHub protection setting was changed by this cleanup.
- Read-only ruleset inspection confirmed `protect-main` remains `active`, with bypass set to `never`; required contexts are `foundation`, `infrastructure-tooling`, and `auth0-neon-e2e`. The separate `PEOS protected admission - staging` ruleset remains `disabled`.
- PR #59's seven workflow runs concluded successfully. Its `foundation` and `infrastructure-tooling` contexts succeeded, but the legacy `auth0-neon-e2e` context was `skipped`, not a live Auth0 E2E PASS. The protected-admission replacement was not enabled or substituted. No formal review was submitted; PR #59 remains Draft.
- The classic branch-protection endpoint returned HTTP 403 to the connected integration, so this record makes no claim that classic branch-protection settings were independently read.

## PEOS result

| Control | Result |
| --- | --- |
| Four specifically authorized Preview deployments removed | PASS |
| Four IDs independently unavailable by deployment lookup | PASS |
| Original Vercel project and project ID still resolve | PASS |
| 49 environment-variable records remain present | PASS |
| All 49 inventoried variables are Preview-only | PASS |
| Stable Production deployment and aliases remain present | PASS |
| Full Preview pagination at audit snapshot (6 pages; 518 records) | PASS |
| PR #59 workflow runs (7/7) | PASS |
| Legacy required `auth0-neon-e2e` context | SKIPPED — not treated as PASS |
| Active `protect-main` ruleset readback | PASS; unchanged, bypass never |
| Protected-admission staging ruleset | DISABLED; no replacement activated |
| Ruleset preservation | No write performed; readback not part of this cleanup |

## Evidence boundary

The four CLI success messages were supplied by the maintainer. The 404 responses, project metadata, environment-variable inventory, six-page Preview deployment snapshot, Production deployment state, Production alias mapping, and deployment IDs/SHAs for the two PR #59 Preview builds were independently read from the connected Vercel account during this reconciliation. GitHub workflow, ruleset, and PR state were read independently; no ruleset mutation or formal review was performed. No secret values were requested, decrypted, or stored.

Recorded: 2026-12-07 (local project session, UTC-03:00).
