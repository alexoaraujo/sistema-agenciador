// Trusted Preview binding contract. The digest deliberately matches the
// v2 digest implemented by the PR58 application route in
// lib/postmerge-runtime-binding.mjs; project identity is independently
// constrained by the server-side operational binding and admission checks.
import { createHash } from "node:crypto";

export const bindingHeader = "x-agency-peos-binding";
export const project = "prj_I7D83LpNZQRk3i2ljbeiCFNqTCkx";
export const neonProject = "steep-fog-20143280";
export const neonBranch = "br-rapid-poetry-b6elpw4l";
export const neonEndpoint = "ep-bitter-cherry-b659o58n";
export const neonHost = neonEndpoint + ".c-2.sa-east-1.aws.neon.tech";
export const branch = "peos-postmerge-preview";
export const branchOrigin = "https://sistema-agenciador-peos-p2-git-peos-postmerge-preview-aoa4.vercel.app";

export function deploymentOrigin(host) {
  return typeof host === "string" &&
    /^sistema-agenciador-peos-p2-[a-z0-9]{6,32}-aoa4\.vercel\.app$/.test(host)
    ? "https://" + host
    : null;
}

export function bindingDigest(value, now = Date.now()) {
  const { deployment, sha, neonBranch: boundBranch, endpoint, host, lease, origin } = value ?? {};
  if (
    typeof origin !== "string" ||
    !origin.startsWith("https://") ||
    deploymentOrigin(origin.slice(8)) !== origin ||
    !/^dpl_[A-Za-z0-9]+$/.test(deployment || "") ||
    !/^[a-f0-9]{40}$/.test(sha || "") ||
    !/^br-[a-z0-9-]{8,60}$/.test(boundBranch || "") ||
    boundBranch === "br-muddy-sound-b6kuslay" ||
    !/^ep-[a-z0-9-]{8,60}$/.test(endpoint || "") ||
    endpoint === "ep-fragrant-poetry-b69sk7pk" ||
    host !== endpoint + ".c-2.sa-east-1.aws.neon.tech" ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(lease || "")
  ) return null;
  const end = Date.parse(lease);
  if (
    !Number.isFinite(now) ||
    !Number.isFinite(end) ||
    end <= now ||
    end - now > 86400000 ||
    new Date(end).toISOString() !== lease.replace("Z", ".000Z")
  ) return null;
  return createHash("sha256").update(JSON.stringify([
    "peos-runtime-binding-v2",
    project,
    branch,
    deployment,
    origin,
    sha,
    boundBranch,
    endpoint,
    host,
    lease,
  ])).digest("hex");
}
