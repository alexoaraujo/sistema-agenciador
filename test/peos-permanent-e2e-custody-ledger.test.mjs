import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,chmod,rm,unlink} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {DatabaseSync} from "node:sqlite";
import {Worker} from "node:worker_threads";
import {initializeCustodyLedger,openCustodyLedger} from "../scripts/e2e/permanent-e2e-custody-ledger.mjs";
import {journalObjectKey} from "../scripts/e2e/permanent-e2e-journal-b2.mjs";
const x={controller:"a".repeat(40),candidate:"b".repeat(40),deployment:"dpl_synthetic",runId:12,attempt:1};
function head(n,d=String(n)){
 const manifestSha256=d.repeat(64);
 return {nextSeq:n,manifestSha256,reference:{key:journalObjectKey(x,n,manifestSha256),versionId:"version-"+n,manifestSha256,ciphertextSha256:"c".repeat(64),ciphertextSize:100,writerIdSha256:"d".repeat(64),writtenAt:"2026-12-09T18:00:00Z",retainUntil:"2027-01-08T18:00:00Z"}};
}
function reservation(h){return {nextSeq:h.nextSeq,manifestSha256:h.manifestSha256,key:h.reference.key,ciphertextSha256:h.reference.ciphertextSha256,ciphertextSize:h.reference.ciphertextSize}}
function commit(db,b,p,h){db.reserveUpload(b,p,reservation(h));return db.compareAndSet(b,p,h)}
async function fixture(t){
 const root=await mkdtemp(join(tmpdir(),"peos-custody-ledger-"));await chmod(root,0o700);
 t.after(()=>rm(root,{recursive:true,force:true}));return root;
}
test("persistência real SQLite, cadeia append-only e recuperação após reinício",async t=>{
 const root=await fixture(t);
 assert.throws(()=>openCustodyLedger(root),/HOLD_CUSTODY_LEDGER_OPEN/);
 initializeCustodyLedger(root);
 assert.throws(()=>initializeCustodyLedger(root),/HOLD_CUSTODY_LEDGER_INITIALIZATION/);
 const a=openCustodyLedger(root);
 try{
  assert.equal(a.read(x),null);assert.deepEqual(commit(a,x,null,head(1)),head(1));
  assert.deepEqual(commit(a,x,head(1),head(2)),head(2));
 }finally{a.close()}
 const b=openCustodyLedger(root);
 try{
  assert.deepEqual(b.read(x),head(2));assert.equal(b.read({...x,attempt:2}),null);
  assert.throws(()=>b.compareAndSet(x,head(1),head(2,"f")),/HOLD_CUSTODY_LEDGER_CAS/);
  assert.throws(()=>b.read(x),/HOLD_CUSTODY_LEDGER_READ/);
 }finally{b.close()}
 const c=openCustodyLedger(root);try{assert.deepEqual(c.read(x),head(2))}finally{c.close()}
});
test("dois workers concorrentes: somente um CAS de gênese vence",async t=>{
 const root=await fixture(t);initializeCustodyLedger(root);
 const moduleURL=new URL("../scripts/e2e/permanent-e2e-custody-ledger.mjs",import.meta.url).href;
 const source="const {parentPort,workerData}=require('node:worker_threads'); (async()=>{const m=await import(workerData.moduleURL);const db=m.openCustodyLedger(workerData.root);try{const before=db.read(workerData.x);parentPort.postMessage({ready:true,before});await new Promise(r=>parentPort.once('message',r));try{db.reserveUpload(workerData.x,null,workerData.reservation);db.compareAndSet(workerData.x,null,workerData.head);parentPort.postMessage({won:true})}catch{parentPort.postMessage({won:false})}}finally{db.close()}})().catch(()=>{process.exitCode=1})";
 const workers=[head(1),head(1,"f")].map(h=>new Worker(source,{eval:true,workerData:{moduleURL,root,x,head:h,reservation:reservation(h)}}));
 t.after(()=>Promise.all(workers.map(w=>w.terminate())));
 const wait=w=>new Promise((resolve,reject)=>{w.once("message",resolve);w.once("error",reject)});
 const ready=await Promise.all(workers.map(wait));
 assert.ok(ready.every(v=>v.ready&&v.before===null));
 const results=workers.map(wait);for(const w of workers)w.postMessage("go");
 const wins=await Promise.all(results);assert.equal(wins.filter(v=>v.won).length,1);
 const db=openCustodyLedger(root);try{assert.deepEqual(db.read(x),wins[0].won?head(1):head(1,"f"))}finally{db.close()}
});
test("adulteração de registro e perda do arquivo não são recuperação válida",async t=>{
 const root=await fixture(t);initializeCustodyLedger(root);
 const a=openCustodyLedger(root);try{commit(a,x,null,head(1))}finally{a.close()}
 const path=join(root,"custody.sqlite"),raw=new DatabaseSync(path);
 try{raw.exec("UPDATE custody_ledger SET digest='invalid'")}finally{raw.close()}
 const b=openCustodyLedger(root);try{assert.throws(()=>b.read(x),/HOLD_CUSTODY_LEDGER_READ/)}finally{b.close()}
 await unlink(path);assert.throws(()=>openCustodyLedger(root),/HOLD_CUSTODY_LEDGER_OPEN/);
});

test("reserva obrigatória, exclusiva e persistente após reinício",async t=>{
 const root=await fixture(t);initializeCustodyLedger(root);
 let db=openCustodyLedger(root);
 try{assert.throws(()=>db.compareAndSet(x,null,head(1)),/HOLD_CUSTODY_LEDGER_CAS/)}finally{db.close()}
 db=openCustodyLedger(root);
 try{assert.equal(db.reserveUpload(x,null,reservation(head(1))).result,"PASS_UPLOAD_RESERVATION_CONTRACT_ONLY")}finally{db.close()}
 db=openCustodyLedger(root);
 try{assert.throws(()=>db.reserveUpload(x,null,reservation(head(1,"f"))),/HOLD_CUSTODY_UPLOAD_RESERVATION/)}finally{db.close()}
 db=openCustodyLedger(root);
 try{assert.throws(()=>db.compareAndSet(x,null,head(1,"f")),/HOLD_CUSTODY_LEDGER_CAS/)}finally{db.close()}
 db=openCustodyLedger(root);
 try{assert.deepEqual(db.compareAndSet(x,null,head(1)),head(1))}finally{db.close()}
 const raw=new DatabaseSync(join(root,"custody.sqlite"));try{raw.exec("DELETE FROM custody_reservations")}finally{raw.close()}
 db=openCustodyLedger(root);try{assert.throws(()=>db.read(x),/HOLD_CUSTODY_LEDGER_READ/)}finally{db.close()}
});
