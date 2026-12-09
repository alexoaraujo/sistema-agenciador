// Offline identity contract only. Inputs must later be obtained by a trusted
// main-only controller. This module does not fetch, attest, publish or authorize.
const REPO = "alexoaraujo/sistema-agenciador";
const PROJECT = "prj_I7D83LpNZQRk3i2ljbeiCFNqTCkx";
const sha = x => typeof x === "string" && /^[a-f0-9]{40}$/.test(x);
const need = (ok, code) => { if (!ok) throw new Error(code); };
export function validatePrepromotionIdentity(d, expected) {
  const e = expected ?? {};
  for (const key of ["main", "candidate", "merge"]) need(sha(e[key]), "INVALID_SHA");
  need(new Set([e.main,e.candidate,e.merge]).size === 3, "DISTINCT_IDENTITIES_REQUIRED");
  need(Number.isSafeInteger(e.pr) && e.pr > 0, "INVALID_PR");
  need(typeof e.deployment === "string" && /^dpl_[A-Za-z0-9]+$/.test(e.deployment), "INVALID_DEPLOYMENT");
  need(d?.main?.ref === "refs/heads/main" && d.main.object?.sha === e.main, "MAIN_REF_CHANGED");
  need(d?.preview?.ref === "refs/heads/preview" && d.preview.object?.sha === e.candidate, "PREVIEW_REF_CHANGED");
  const p = d?.pr;
  need(p?.number === e.pr && p.state === "open" && p.draft === false &&
    p.base?.ref === "main" && p.base.sha === e.main && p.base.repo?.full_name === REPO &&
    p.head?.ref === "preview" && p.head.sha === e.candidate && p.head.repo?.full_name === REPO &&
    p.merge_commit_sha === e.merge && p.mergeable === true, "PROMOTION_PR_REJECTED");
  const c = d?.candidateCommit, m = d?.mergeCommit;
  need(c?.sha === e.candidate && sha(c.tree?.sha), "CANDIDATE_COMMIT_REJECTED");
  need(m?.sha === e.merge && Array.isArray(m.parents) && m.parents.length === 2 &&
    m.parents[0]?.sha === e.main && m.parents[1]?.sha === e.candidate, "MERGE_PARENTS_REJECTED");
  // A deployment of the candidate cannot prove a different prospective merge tree.
  need(sha(m.tree?.sha) && m.tree.sha === c.tree.sha, "MERGE_TREE_DIFFERS_FROM_DEPLOYED_CANDIDATE");
  const v = d?.deployment;
  need(v?.id === e.deployment && v.projectId === PROJECT && v.readyState === "READY" &&
    (v.target === null || v.target === "preview") &&
    v.meta?.githubCommitRef === "preview" && v.meta.githubCommitSha === e.candidate,
    "PREVIEW_DEPLOYMENT_REJECTED");
  need(typeof v.url === "string" && /^sistema-agenciador-peos-p2-[a-z0-9]{6,32}-aoa4\.vercel\.app$/.test(v.url),
    "IMMUTABLE_DEPLOYMENT_HOST_REJECTED");
  return Object.freeze({result:"PASS_PREPROMOTION_IDENTITY_CONTRACT_ONLY",pr:e.pr,
    main:e.main,candidate:e.candidate,merge:e.merge,tree:c.tree.sha,deployment:e.deployment,
    operationalAdmission:"NOT_ATTESTED",mergeAuthorized:false});
}
