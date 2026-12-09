// Reviewed repository-local candidate allowlist. Never accept an arbitrary URL.
const candidates=Object.freeze({
  "32":Object.freeze({number:32,branch:"fix/peos-combined-p2-20261203",baseRef:"feat/p0-domain-foundation",environment:"AGENCY-P2-Combined-E2E",origin:"https://sistema-agenciador-git-fix-peos-combined-p2-20261203-aoa4.vercel.app"}),
  "38":Object.freeze({number:38,branch:"audit/peos-chain-consolidated-20261204",baseRef:"main",baseSha:"37beece2b529beb785243276de115eba96369768",environment:"AGENCY-P2-Combined-E2E-PR38",origin:"https://sistema-agenciador-git-audit-peos-chain-consolidate-d566e2-aoa4.vercel.app"}),
  "postmerge":Object.freeze({number:0,branch:"peos-postmerge-preview-main-20261208",baseRef:"main",environment:"AGENCY-P2-PostMerge-E2E",origin:"https://sistema-agenciador-peos-p2-git-peos-postmerge-previ-4d4230-aoa4.vercel.app"}),
});
export function reviewedCandidate(pr){
  if(typeof pr!=="string" || !Object.hasOwn(candidates,pr)) throw new Error("CANDIDATE_PR_NOT_ALLOWLISTED");
  return candidates[pr];
}

// Separate post-merge browser target; never accepted by reviewedCandidate().
export const postMergePreview=Object.freeze({branch:"peos-postmerge-preview",environment:"AGENCY-P2-PostMerge-E2E",origin:"https://sistema-agenciador-git-peos-postmerge-preview-aoa4.vercel.app"});
