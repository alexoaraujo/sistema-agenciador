import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,readFile,rm,chmod,writeFile,symlink,link} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {openLocalJournal,inspectJournal,readAnchoredLocalJournal} from "../scripts/e2e/permanent-e2e-journal.mjs";
const x={controller:"a".repeat(40),candidate:"b".repeat(40),deployment:"dpl_synthetic",runId:12,attempt:1};
const label="PEOS E2E 12-1-"+"c".repeat(16),id="00000000-0000-4000-8000-000000000001";
const intent={phase:"CREATE_INTENT",resource:"companies",label,fixture:{name:label,city:"Santos",uf:"SP"}};
async function fixture(t){const d=await mkdtemp(join(tmpdir(),"peos-journal-"));await chmod(d,0o700);t.after(()=>rm(d,{recursive:true,force:true}));const j=await openLocalJournal(d,x);return {d,j,path:join(d,"peos-e2e-12-1.jsonl")}}
test("intenção fsync antes de mutação, recuperação local e encadeamento",async t=>{
 const f=await fixture(t);await f.j.append(intent);assert.equal(f.j.inspect().unresolved[0].phase,"CREATE_INTENT");
 await f.j.append({phase:"CREATED",resource:"companies",label,id});
 assert.equal(f.j.inspect().unresolved[0].id,id);
 await f.j.append({phase:"ARCHIVED_OR_CANCELLED",resource:"companies",label,id});
 await f.j.close();
 const b=await readFile(f.path);assert.equal(inspectJournal(b,x).unresolved.length,0);
 assert.throws(()=>inspectJournal(b.subarray(0,-1),x));assert.throws(()=>inspectJournal(b,{...x,attempt:2}));
 const c=Buffer.from(b);c[c.indexOf("Santos")]=66;assert.throws(()=>inspectJournal(c,x));
 await assert.rejects(openLocalJournal(f.d,x),/HOLD_LOCAL_JOURNAL_OPEN/);
});
test("journal rejeita segredo e transição sem intenção",async t=>{const f=await fixture(t);await assert.rejects(f.j.append({...intent,password:"synthetic"}),/HOLD_LOCAL_JOURNAL_APPEND/);await assert.rejects(f.j.append(intent));await f.j.close()});
test("Auth0 intenção, ID e exclusão confirmada",async t=>{const f=await fixture(t),marker="peos-12-1-"+"d".repeat(32),a={marker,email:marker+"@example.invalid",connection:"synthetic"};
 await f.j.append({phase:"AUTH0_CREATE_INTENT",...a});assert.equal(f.j.inspect().auth0Pending,true);
 await f.j.append({phase:"AUTH0_CREATED",...a,userId:"auth0|synthetic"});
 await f.j.append({phase:"AUTH0_DELETED_AND_ABSENT",...a,userId:"auth0|synthetic"});
 assert.equal(f.j.inspect().auth0Pending,false);await f.j.close();
});

test("recuperação local exige âncora independente e não altera arquivo",async t=>{
 const f=await fixture(t);await f.j.append(intent);
 const prefix=await readFile(f.path);
 await f.j.append({phase:"CREATED",resource:"companies",label,id});
 const {lastHash,nextSeq}=f.j.inspect(),anchor={lastHash,nextSeq};await f.j.close();
 const original=await readFile(f.path),r=await readAnchoredLocalJournal(f.d,x,anchor);
 assert.equal(r.result,"PASS_ANCHORED_LOCAL_JOURNAL_READ_ONLY");
 assert.equal(r.operationalAdmission,"NOT_ATTESTED");assert.equal(r.unresolved[0].id,id);
 assert.deepEqual(await readFile(f.path),original);
 await assert.rejects(readAnchoredLocalJournal(f.d,x,{...anchor,lastHash:"0".repeat(64)}),/HOLD_ANCHORED_LOCAL_JOURNAL_READ/);
 await assert.rejects(readAnchoredLocalJournal(f.d,x,{...anchor,nextSeq:nextSeq-1}),/HOLD_ANCHORED_LOCAL_JOURNAL_READ/);
 await writeFile(f.path,prefix);
 assert.equal(inspectJournal(prefix,x).nextSeq,nextSeq-1);
 await assert.rejects(readAnchoredLocalJournal(f.d,x,anchor),/HOLD_ANCHORED_LOCAL_JOURNAL_READ/);
});
test("recuperação rejeita permissões, hardlink e symlink",async t=>{
 const f=await fixture(t);const {lastHash,nextSeq}=f.j.inspect(),anchor={lastHash,nextSeq};await f.j.close();
 await chmod(f.path,0o644);
 await assert.rejects(readAnchoredLocalJournal(f.d,x,anchor),/HOLD_ANCHORED_LOCAL_JOURNAL_READ/);
 await chmod(f.path,0o600);const other=join(f.d,"other.jsonl");await link(f.path,other);
 await assert.rejects(readAnchoredLocalJournal(f.d,x,anchor),/HOLD_ANCHORED_LOCAL_JOURNAL_READ/);
 await rm(f.path);await symlink(other,f.path);
 await assert.rejects(readAnchoredLocalJournal(f.d,x,anchor),/HOLD_ANCHORED_LOCAL_JOURNAL_READ/);
});
