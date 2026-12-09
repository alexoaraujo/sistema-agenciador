import test from "node:test";
import assert from "node:assert/strict";
import {validatePrepromotionIdentity} from "../scripts/e2e/prepromotion-identity.mjs";
const repo = {full_name:"alexoaraujo/sistema-agenciador"};
const e = {main:"a".repeat(40),candidate:"b".repeat(40),merge:"c".repeat(40),pr:100,deployment:"dpl_Test"};
const tree = {sha:"d".repeat(40)};
const fixture = () => ({
  main:{ref:"refs/heads/main",object:{sha:e.main}},
  preview:{ref:"refs/heads/preview",object:{sha:e.candidate}},
  pr:{number:e.pr,state:"open",draft:false,mergeable:true,merge_commit_sha:e.merge,
    base:{ref:"main",sha:e.main,repo:{...repo}},head:{ref:"preview",sha:e.candidate,repo:{...repo}}},
  candidateCommit:{sha:e.candidate,tree:{...tree}},
  mergeCommit:{sha:e.merge,tree:{...tree},parents:[{sha:e.main},{sha:e.candidate}]},
  deployment:{id:e.deployment,projectId:"prj_I7D83LpNZQRk3i2ljbeiCFNqTCkx",readyState:"READY",
    target:null,url:"sistema-agenciador-peos-p2-4k7cxktbq-aoa4.vercel.app",meta:{githubCommitRef:"preview",githubCommitSha:e.candidate}}
});
test("candidate identity is distinct from postmerge admission and never authorizes merge",()=>{
  const out=validatePrepromotionIdentity(fixture(),e);
  assert.equal(out.result,"PASS_PREPROMOTION_IDENTITY_CONTRACT_ONLY");
  assert.equal(out.operationalAdmission,"NOT_ATTESTED");
  assert.equal(out.mergeAuthorized,false);
});
const cases = [
  ["main moved",d=>d.main.object.sha=e.candidate],
  ["preview moved",d=>d.preview.object.sha=e.main],
  ["wrong branch",d=>d.pr.head.ref="development"],
  ["fork",d=>d.pr.head.repo.full_name="other/repo"],
  ["draft",d=>d.pr.draft=true],
  ["closed",d=>d.pr.state="closed"],
  ["conflict",d=>d.pr.mergeable=false],
  ["changed merge",d=>d.pr.merge_commit_sha=e.candidate],
  ["wrong parent order",d=>d.mergeCommit.parents.reverse()],
  ["different merge tree",d=>d.mergeCommit.tree.sha=e.main],
  ["missing candidate tree",d=>delete d.candidateCommit.tree],
  ["wrong project",d=>d.deployment.projectId="prj_other"],
  ["production",d=>d.deployment.target="production"],
  ["not ready",d=>d.deployment.readyState="BUILDING"],
  ["wrong deploy sha",d=>d.deployment.meta.githubCommitSha=e.merge],
  ["wrong deploy branch",d=>d.deployment.meta.githubCommitRef="development"],
  ["wrong deploy id",d=>d.deployment.id="dpl_Other"],
  ["missing target",d=>delete d.deployment.target],
  ["invalid host",d=>d.deployment.url="candidate.vercel.app.example.org"],
  ["unrelated Vercel host",d=>d.deployment.url="other-project.vercel.app"],
  ["mutable branch alias",d=>d.deployment.url="sistema-agenciador-peos-p2-git-preview-aoa4.vercel.app"],
  ["missing deployment",d=>delete d.deployment]
];
for (const [name, mutate] of cases) test("reject "+name,()=>{const d=fixture();mutate(d);assert.throws(()=>validatePrepromotionIdentity(d,e));});
test("reject collapsed main/candidate identity",()=>assert.throws(()=>validatePrepromotionIdentity(fixture(),{...e,candidate:e.main})));
