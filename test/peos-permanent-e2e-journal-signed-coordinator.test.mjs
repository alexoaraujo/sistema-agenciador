import {test} from "node:test";
import assert from "node:assert/strict";
import {generateKeyPairSync,createHash} from "node:crypto";
import {mkdtemp,chmod,rm,mkdir} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {openSignedCustodiedJournal} from "../scripts/e2e/permanent-e2e-journal-signed-coordinator.mjs";
import {createCustodyHttpHandler} from "../scripts/e2e/permanent-e2e-custody-http.mjs";
import {createCustodyHeadPublisher} from "../scripts/e2e/permanent-e2e-custody-head-publisher.mjs";
import {initializeCustodyLedger,openCustodyLedger} from "../scripts/e2e/permanent-e2e-custody-ledger.mjs";
import {readJournalObject} from "../scripts/e2e/permanent-e2e-journal-b2-object.mjs";
const x={controller:"a".repeat(40),candidate:"b".repeat(40),deployment:"dpl_synthetic",runId:12,attempt:1};
const now=Date.parse("2026-12-09T18:20:00Z"),clock=()=>now;
const hash=b=>createHash("sha256").update(b).digest("hex");
const canonical=v=>JSON.stringify(v,(_,o)=>o&&typeof o==="object"&&!Array.isArray(o)?Object.fromEntries(Object.keys(o).sort().map(k=>[k,o[k]])):o);
const origin="https://custody.example.invalid",recipient="age1"+"q".repeat(58);
const guard=async()=>{};
async function fixture(t,{lose=false}={}){
 const d=await mkdtemp(join(tmpdir(),"peos-composed-"));await chmod(d,0o700);t.after(()=>rm(d,{recursive:true,force:true}));
 const root=join(d,"ledger"),directory=join(d,"journal");await mkdir(root,{mode:0o700});await mkdir(directory,{mode:0o700});
 initializeCustodyLedger(root);const ledger=openCustodyLedger(root);t.after(()=>ledger.close());
 const {publicKey,privateKey}=generateKeyPairSync("ed25519"),objects=new Map(),calls=[];
 const scope=mode=>({result:"PASS_JOURNAL_B2_AUTHENTICATED_SCOPE_ONLY",mode,keyIdSha256:(mode==="write"?"d":"e").repeat(64),operationalAdmission:"NOT_ATTESTED",liveExecutionAuthorized:false});
 const reader={readScope:async()=>scope("read"),getObject:async a=>{const o=objects.get(a.key);assert.equal(a.versionId,o.versionId);calls.push("readback");return {metadata:{VersionId:o.versionId,ContentLength:o.bytes.length},ciphertext:Buffer.from(o.bytes)}},getRetention:async a=>({Retention:{Mode:"COMPLIANCE",RetainUntilDate:objects.get(a.key).until}})};
 const publisher=createCustodyHeadPublisher({ledger,privateKey,clock,authorize:async(p,q)=>({result:"PASS_CUSTODY_PUBLISHER_AUTHORIZATION_CONTRACT_ONLY",operationalAdmission:"NOT_ATTESTED",requestSha256:hash(canonical(q))}),verifyCandidate:async(b,h)=>readJournalObject(b,h.nextSeq,h.manifestSha256,h.reference,{...reader,guard,clock})});
 const handler=createCustodyHttpHandler({origin,expectedOriginSha256:hash(origin),clock,authenticate:async(token,q)=>({result:"PASS_CUSTODY_REQUEST_IDENTITY_ONLY",operationalAdmission:"NOT_ATTESTED",requestSha256:hash(canonical(q))}),publish:async(q,p)=>{calls.push(q.operation);return publisher(q,p)}});
 const options={guard,origin,expectedOriginSha256:hash(origin),publicKey,expectedPublicKeySha256:hash(publicKey.export({type:"spki",format:"der"})),getIdentityToken:async()=>"aaa.bbb.ccc",clock,recipient,expectedRecipientSha256:hash(recipient),encrypt:async b=>Buffer.concat([Buffer.from("age-encryption.org/v1\n"),hash(b).match(/../g)?Buffer.from(hash(b),"hex"):Buffer.alloc(32)]),fetcher:async(url,o)=>{const response=await handler(new Request(url,o));if(lose&&JSON.parse(o.body).operation==="reserve")throw Error("lost");return response},createReaderAdapters:async()=>reader,createWriterAdapters:async()=>({readScope:async()=>scope("write"),putObject:async(a,b)=>{calls.push("put");assert.equal(objects.has(a.key),false);const versionId="v"+(objects.size+1);objects.set(a.key,{bytes:Buffer.from(b),versionId,until:a.objectLockRetainUntilDate});return {VersionId:versionId}}})};
 return {directory,options,calls,ledger,objects};
}
test("cadeia composta HTTPS, assinatura, reserva SQLite, PUT, readback e CAS",async t=>{
 const f=await fixture(t),j=await openSignedCustodiedJournal(f.directory,x,f.options);
 try{
  assert.equal(f.ledger.read(x).nextSeq,1);
  const label="PEOS E2E 12-1-"+"f".repeat(16);
  const r=await j.append({phase:"CREATE_INTENT",resource:"companies",label,fixture:{name:label,city:"Test",uf:"SP"}});
  assert.equal(r.nextSeq,2);assert.equal(f.ledger.read(x).nextSeq,2);assert.equal(f.objects.size,2);
  assert.deepEqual(f.calls.filter(v=>["reserve","put","readback","cas"].includes(v)),["reserve","put","readback","cas","readback","reserve","put","readback","cas","readback"]);
 }finally{await j.close()}
});
test("perda do recibo de reserva impede PUT e confirmação de gênese",async t=>{
 const f=await fixture(t,{lose:true});
 await assert.rejects(openSignedCustodiedJournal(f.directory,x,f.options),/HOLD_SIGNED_CUSTODIED_JOURNAL/);
 assert.equal(f.objects.size,0);assert.equal(f.ledger.read(x),null);assert.equal(f.calls.filter(v=>v==="reserve").length,1);
});
