// Non-secret, exact runtime binding for the dedicated post-merge Preview.
import {createHash} from "node:crypto";
import {operationalBinding} from "../../lib/operational-binding.mjs";
export const bindingHeader="x-agency-peos-binding";
export const project="prj_I7D83LpNZQRk3i2ljbeiCFNqTCkx";
export const neonProject="steep-fog-20143280";
export const neonBranch="br-rapid-poetry-b6elpw4l";
export const neonEndpoint="ep-bitter-cherry-b659o58n";
export const neonHost=neonEndpoint+".c-2.sa-east-1.aws.neon.tech";
export const branch="peos-postmerge-preview";
// Expected deterministic branch alias for the dedicated P2 project and branch.
// This constant is not proof that the alias exists: admission must match it to
// the exact alias list returned by Vercel for the selected READY deployment.
export const branchOrigin="https://sistema-agenciador-peos-p2-git-peos-postmerge-preview-aoa4.vercel.app";
// Accept only immutable per-deployment hostnames; never accept the branch alias.
export function deploymentOrigin(host){
  return typeof host==="string"&&/^sistema-agenciador-peos-p2-[a-z0-9]{6,32}-aoa4\.vercel\.app$/.test(host)?"https://"+host:null;
}
export function dedicatedOrigin(env){
  if(env.VERCEL_ENV!=="preview"||env.VERCEL_PROJECT_ID!==project||env.VERCEL_GIT_COMMIT_REF!==branch||env.APP_BASE_URL!==branchOrigin||!/^dpl_[A-Za-z0-9]+$/.test(env.VERCEL_DEPLOYMENT_ID||""))return null;
  return deploymentOrigin(env.VERCEL_URL);
}
export function bindingDigest(v,now=Date.now()){
  const {deployment,sha,neonProjectId,neonBranch:boundBranch,endpoint,host,lease,origin}=v;
  if(neonProjectId!==neonProject||boundBranch!==neonBranch||endpoint!==neonEndpoint||host!==neonHost||typeof origin!=="string"||!origin.startsWith("https://")||deploymentOrigin(origin.slice(8))!==origin||!/^dpl_[A-Za-z0-9]+$/.test(deployment||"")||! /^[a-f0-9]{40}$/.test(sha||"")||
    !/^br-[a-z0-9-]{8,60}$/.test(neonBranch||"")||neonBranch==="br-muddy-sound-b6kuslay"||
    !/^ep-[a-z0-9-]{8,60}$/.test(endpoint||"")||endpoint==="ep-fragrant-poetry-b69sk7pk"||
    host!==endpoint+".c-2.sa-east-1.aws.neon.tech"||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(lease||""))return null;
  const end=Date.parse(lease);
  if(!Number.isFinite(now)||!Number.isFinite(end)||end<=now||end-now>86400000||new Date(end).toISOString()!==lease.replace("Z",".000Z"))return null;
  return createHash("sha256").update(JSON.stringify(["peos-runtime-binding-v3",project,branch,deployment,origin,sha,neonProjectId,boundBranch,endpoint,host,lease])).digest("hex");
}
export function runtimeBindingDigest(env,now=Date.now()){
  const origin=dedicatedOrigin(env);
  if(!origin||!operationalBinding(env,now))return null;
  return bindingDigest({origin,deployment:env.VERCEL_DEPLOYMENT_ID,sha:env.VERCEL_GIT_COMMIT_SHA,neonProjectId:env.AGENCY_OPERATIONAL_NEON_PROJECT_ID,neonBranch:env.AGENCY_OPERATIONAL_BRANCH_ID,endpoint:env.AGENCY_OPERATIONAL_ENDPOINT_ID,host:env.AGENCY_DB_HOST,lease:env.AGENCY_OPERATIONAL_LEASE_EXPIRES_AT},now);
}
// Only the dedicated Preview or an explicit proof request is subject to this
// additional binding check. It never substitutes for owner authorization.
export function verifyRequestBinding(env,expected,now=Date.now()){
  // A deliberately disabled deployment still returns the normal owner-only disabled error.
  if(expected===null&&(env.VERCEL_GIT_COMMIT_REF!==branch||env.AGENCY_OPERATIONAL_API_ENABLED==="false"))return {required:false,digest:null};
  const digest=runtimeBindingDigest(env,now);
  return {required:true,digest:digest&&expected===digest?digest:null};
}
