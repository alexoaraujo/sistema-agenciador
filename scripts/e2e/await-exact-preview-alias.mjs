import { setTimeout as delay } from "node:timers/promises";

// No fallback to a different SHA, branch, project, target or URL.
export async function awaitExactPreviewAlias({projectId, teamId, branch, sha, hostname, headers,
  fetchImpl = fetch, sleep = delay, attempts = 20}) {
  if (!/^[a-f0-9]{40}$/.test(sha ?? "")) throw new Error("VERCEL_EXACT_SHA_INVALID");
  let sawReady = false;
  for (let attempt = 0; attempt < attempts; attempt++) {
    const query = new URLSearchParams({projectId, teamId, limit: "20", sha, branch});
    const response = await fetchImpl("https://api.vercel.com/v6/deployments?" + query,
      {headers, redirect: "error", signal: AbortSignal.timeout(15_000)});
    if (!response.ok) throw new Error("VERCEL_DEPLOYMENT_LIST_FAILED_" + response.status);
    const body = await response.json();
    const selected = (body.deployments || []).find(item =>
      item.projectId === projectId && item.meta?.githubCommitSha === sha &&
      item.meta?.githubCommitRef === branch && item.target !== "production" &&
      typeof item.url === "string");
    const state = selected?.readyState || selected?.state;
    if (["ERROR", "CANCELED"].includes(state)) throw new Error("VERCEL_PREVIEW_DEPLOYMENT_FAILED");
    if (state === "READY") {
      sawReady = true;
      const deploymentId = selected.uid || selected.id;
      if (typeof deploymentId !== "string" || !deploymentId.startsWith("dpl_")) {
        throw new Error("VERCEL_DEPLOYMENT_ID_INVALID");
      }
      const aliasQuery = new URLSearchParams({teamId});
      const aliasResponse = await fetchImpl(
        "https://api.vercel.com/v2/deployments/" + encodeURIComponent(deploymentId) + "/aliases?" + aliasQuery,
        {headers, redirect: "error", signal: AbortSignal.timeout(15_000)});
      if (!aliasResponse.ok) throw new Error("VERCEL_DEPLOYMENT_ALIAS_READ_FAILED_" + aliasResponse.status);
      const aliasBody = await aliasResponse.json();
      const aliases = (aliasBody.aliases || []).map(item => typeof item === "string" ? item : item.alias);
      if (aliases.includes(hostname)) return deploymentId;
    }
    if (attempt + 1 < attempts) await sleep(15_000);
  }
  throw new Error(sawReady ? "VERCEL_BRANCH_ALIAS_NOT_BOUND_TO_EXACT_SHA" : "VERCEL_EXACT_SHA_PREVIEW_NOT_READY");
}
