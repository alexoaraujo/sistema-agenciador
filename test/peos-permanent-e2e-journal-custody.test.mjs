import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,readFile,rm,chmod} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createHash} from "node:crypto";
import {openLocalJournal,readAnchoredLocalJournal} from "../scripts/e2e/permanent-e2e-journal.mjs";
import {buildJournalCheckpoint,recoverJournalCheckpoint} from "../scripts/e2e/permanent-e2e-journal-custody.mjs";
const x={controller:"a".repeat(40),candidate:"b".repeat(40),deployment:"dpl_synthetic",runId:12,attempt:1};
const label="PEOS E2E 12-1-"+"c".repeat(16),id="00000000-0000-4000-8000-000000000001";
const intent={phase:"CREATE_INTENT",resource:"companies",label,fixture:{name:label,city:"Santos",uf:"SP"}};
const hash=b=>createHash("sha256").update(b).digest("hex");
async function history(t){
 const d=await mkdtemp(join(tmpdir(),"peos-custody-"));await chmod(d,0o700);t.after(()=>rm(d,{recursive:true,force:true}));
 const j=await openLocalJournal(d,x),p=join(d,"peos-e2e-12-1.jsonl");
 try{
  const genesis=await readFile(p),a=buildJournalCheckpoint(genesis,x);
  await j.append(intent);const pending=await readFile(p);
  const b=buildJournalCheckpoint(pending,x,{manifestBytes:a.manifestBytes,journalBytes:genesis,expectedManifestSha256:a.manifestSha256});
  await j.append({phase:"CREATED",resource:"companies",label,id});
  const latest=await readFile(p),c=buildJournalCheckpoint(latest,x,{manifestBytes:b.manifestBytes,journalBytes:pending,expectedManifestSha256:b.manifestSha256});
  return {d,genesis,pending,latest,a,b,c};
 }finally{await j.close()}
}
test("checkpoint encadeia conteúdo e permite recuperação local ancorada",async t=>{
 const f=await history(t);
 assert.equal(JSON.parse(f.c.manifestBytes).previousManifestSha256,f.b.manifestSha256);
 const r=recoverJournalCheckpoint(f.c.manifestBytes,f.latest,x,f.c.manifestSha256);
 assert.equal(r.result,"PASS_JOURNAL_CHECKPOINT_CONTRACT_ONLY");
 assert.equal(r.pendingFixtures,1);assert.equal(r.liveExecutionAuthorized,false);
 assert.equal((await readAnchoredLocalJournal(f.d,x,r.anchor)).unresolved[0].id,id);
 assert.ok(!f.c.manifestBytes.includes(Buffer.from(label)));
});
test("rejeita rollback, truncamento, alteração de bytes, identidade e digest",async t=>{
 const f=await history(t);
 for(const args of [[f.b.manifestBytes,f.pending,x,f.c.manifestSha256],[f.c.manifestBytes,f.pending,x,f.c.manifestSha256],[f.c.manifestBytes,f.latest,{...x,attempt:2},f.c.manifestSha256],[f.c.manifestBytes,f.latest,x,"0".repeat(64)],[f.c.manifestBytes,Buffer.concat([f.latest,Buffer.from("x")]),x,f.c.manifestSha256]])assert.throws(()=>recoverJournalCheckpoint(...args),/HOLD_JOURNAL_CHECKPOINT_RECOVERY/);
 assert.throws(()=>buildJournalCheckpoint(f.pending,x),/HOLD_JOURNAL_CHECKPOINT_BUILD/);
 assert.throws(()=>buildJournalCheckpoint(f.genesis,x,{manifestBytes:f.b.manifestBytes,journalBytes:f.pending,expectedManifestSha256:f.b.manifestSha256}),/HOLD_JOURNAL_CHECKPOINT_BUILD/);
 assert.throws(()=>buildJournalCheckpoint(f.latest,x,{manifestBytes:f.b.manifestBytes,journalBytes:f.genesis,expectedManifestSha256:f.b.manifestSha256}),/HOLD_JOURNAL_CHECKPOINT_BUILD/);
 const v=JSON.parse(f.c.manifestBytes);v.operationalAdmission="PASS";
 const bad=Buffer.from(JSON.stringify(v)+"\n");
 assert.throws(()=>recoverJournalCheckpoint(bad,f.latest,x,hash(bad)),/HOLD_JOURNAL_CHECKPOINT_RECOVERY/);
});
