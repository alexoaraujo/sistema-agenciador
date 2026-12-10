import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {journalB2Scope as s,journalObjectKey,verifyJournalB2KeyScope,verifyJournalB2Readback} from "../scripts/e2e/permanent-e2e-journal-b2.mjs";
const x={controller:"a".repeat(40),candidate:"b".repeat(40),deployment:"dpl_synthetic",runId:12,attempt:1},seq=3,manifest="c".repeat(64);
const hash=b=>createHash("sha256").update(b).digest("hex");
const ciphertext=Buffer.from("synthetic ciphertext bytes, not actual encryption");
const now=Date.parse("2026-12-09T18:20:00Z");
const key=journalObjectKey(x,seq,manifest);
const ref={key,versionId:"synthetic-version",manifestSha256:manifest,ciphertextSha256:hash(ciphertext),ciphertextSize:ciphertext.length,writerIdSha256:"d".repeat(64),writtenAt:"2026-12-09T18:00:00Z",retainUntil:"2027-01-08T18:00:00Z"};
const evidence={key,readerIdSha256:"e".repeat(64),metadata:{VersionId:ref.versionId,ContentLength:ciphertext.length},retention:{Mode:"COMPLIANCE",RetainUntilDate:ref.retainUntil}};
const storage=mode=>({s3ApiUrl:s.endpoint,allowed:{buckets:[{id:s.bucketId,name:s.bucket}],namePrefix:s.prefix,capabilities:["listBuckets","readBucketRetentions",...(mode==="write"?["writeFiles","writeFileRetentions"]:["readFiles","readFileRetentions"])]}});
const bucket={bucketId:s.bucketId,bucketName:s.bucket,bucketType:"allPrivate",fileLockConfiguration:{isClientAuthorizedToRead:true,value:{isFileLockEnabled:true}}};
test("prefixo exclusivo, identidade e checkpoint",()=>{
 assert.ok(key.startsWith(s.prefix));assert.ok(!key.startsWith("sistema-agenciador/backups/"));
 assert.notEqual(key,journalObjectKey({...x,attempt:2},seq,manifest));
 for(const [b,n,m] of [[{...x,deployment:"../bad"},seq,manifest],[x,0,manifest],[x,65,manifest],[x,seq,"bad"]])assert.throws(()=>journalObjectKey(b,n,m),/HOLD_JOURNAL_B2_OBJECT_KEY/);
});
test("chaves B2 de escrita e leitura com privilégios mínimos",()=>{
 for(const mode of ["write","read"]){
  assert.equal(verifyJournalB2KeyScope(mode,storage(mode),bucket).operationalAdmission,"NOT_ATTESTED");
  for(const cap of ["deleteFiles","bypassGovernance","writeBuckets",mode==="write"?"readFiles":"writeFiles"]){
   const p=storage(mode);p.allowed.capabilities.push(cap);assert.throws(()=>verifyJournalB2KeyScope(mode,p,bucket),/HOLD_JOURNAL_B2_KEY_SCOPE/);
  }
  const p=storage(mode);p.allowed.namePrefix="sistema-agenciador/backups/";assert.throws(()=>verifyJournalB2KeyScope(mode,p,bucket));
  assert.throws(()=>verifyJournalB2KeyScope(mode,storage(mode),{...bucket,bucketType:"allPublic"}));
  assert.throws(()=>verifyJournalB2KeyScope(mode,storage(mode),{...bucket,fileLockConfiguration:{isClientAuthorizedToRead:true,value:{isFileLockEnabled:false}}}));
 }
});
test("readback por versão e digest, sem atestar custódia real",()=>{
 assert.deepEqual(verifyJournalB2Readback(x,seq,manifest,ref,evidence,ciphertext,now),{result:"PASS_JOURNAL_B2_READBACK_CONTRACT_ONLY",operationalAdmission:"NOT_ATTESTED",liveExecutionAuthorized:false});
 const run=(r=ref,e=evidence,b=ciphertext,t=now)=>verifyJournalB2Readback(x,seq,manifest,r,e,b,t);
 assert.equal(run(ref,{...evidence,retention:{...evidence.retention,RetainUntilDate:"2027-01-09T18:00:00Z"}}).result,"PASS_JOURNAL_B2_READBACK_CONTRACT_ONLY");
 for(const r of [{...ref,versionId:"null"},{...ref,key:key+"x"},{...ref,manifestSha256:"0".repeat(64)},{...ref,retainUntil:"2026-12-10T18:00:00Z"},{...ref,writtenAt:"2026-12-10T18:00:00Z"}])assert.throws(()=>run(r),/HOLD_JOURNAL_B2_READBACK/);
 for(const e of [{...evidence,readerIdSha256:ref.writerIdSha256},{...evidence,metadata:{...evidence.metadata,VersionId:"other"}},{...evidence,metadata:{...evidence.metadata,ContentLength:1}},{...evidence,retention:{...evidence.retention,Mode:"GOVERNANCE"}},{...evidence,retention:{...evidence.retention,RetainUntilDate:"2027-01-07T18:00:00Z"}}])assert.throws(()=>run(ref,e),/HOLD_JOURNAL_B2_READBACK/);
 assert.throws(()=>run(ref,evidence,Buffer.alloc(ciphertext.length)),/HOLD_JOURNAL_B2_READBACK/);
 assert.throws(()=>run(ref,evidence,ciphertext,Date.parse(ref.retainUntil)),/HOLD_JOURNAL_B2_READBACK/);
});
