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
- The complete Preview deployment inventory was paginated across six pages: **516 records** total, comprising **258 READY**, **227 CANCELED**, and **31 ERROR**. The four individually checked IDs are not retrievable (404).
- No ruleset or GitHub protection setting was changed by this cleanup.

## PEOS result

| Control | Result |
| --- | --- |
| Four specifically authorized Preview deployments removed | PASS |
| Four IDs independently unavailable by deployment lookup | PASS |
| Original Vercel project and project ID still resolve | PASS |
| 49 environment-variable records remain present | PASS |
| All 49 inventoried variables are Preview-only | PASS |
| Stable Production deployment and aliases remain present | PASS |
| Full historical Preview pagination (6 pages; 516 records) | PASS |
| Ruleset preservation | No write performed; readback not part of this cleanup |

## Evidence boundary

The four CLI success messages were supplied by the maintainer. The 404 responses, project metadata, environment-variable inventory, complete six-page Preview deployment inventory, Production deployment state, and Production alias mapping were independently read from the connected Vercel account during this reconciliation. No secret values were requested, decrypted, or stored.

Recorded: 2026-12-07 (local project session, UTC-03:00).
