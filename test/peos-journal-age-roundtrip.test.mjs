// Teste exclusivo de CI sintético; não recebe identidade ou credencial real.
import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,readFile,rm,chmod,mkdir} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {spawnSync} from "node:child_process";
import {createHash} from "node:crypto";
import {openLocalJournal} from "../scripts/e2e/permanent-e2e-journal.mjs";
import {buildJournalCheckpoint} from "../scripts/e2e/permanent-e2e-journal-custody.mjs";
import {encryptJournalCheckpoint,decryptJournalCheckpoint} from "../scripts/e2e/permanent-e2e-journal-envelope.mjs";
import {createLocalAgeEncryptor,createLocalAgeDecryptor} from "../scripts/e2e/permanent-e2e-journal-age.mjs";
const x={controller:"a".repeat(40),candidate:"b".repeat(40),deployment:"dpl_synthetic",runId:12,attempt:1};
const hash=b=>createHash("sha256").update(b).digest("hex");
const tools=process.env.PEOS_SYNTHETIC_AGE_DIR;
const digest=process.env.PEOS_SYNTHETIC_AGE_SHA256;
const childEnv={PATH:"/usr/bin:/bin",HOME:"/nonexistent",LANG:"C",LC_ALL:"C"};
function keygen(args){
 const r=spawnSync(join(tools,"age-keygen"),args,{env:childEnv,timeout:10000,maxBuffer:4096,stdio:["ignore","pipe","ignore"]});
 assert.ok(!r.error&&r.status===0&&r.signal===null,"synthetic keygen failed");
 return r.stdout.toString("ascii").trim();
}
test("age real: roundtrip de journal sintético, identidade errada e adulteração",async t=>{
 assert.ok(tools&&/^[a-f0-9]{64}$/.test(digest??""),"synthetic toolchain required");
 const dir=await mkdtemp(join(tmpdir(),"peos-age-roundtrip-"));await chmod(dir,0o700);t.after(()=>rm(dir,{recursive:true,force:true}));
 const identity=join(dir,"identity"),wrong=join(dir,"wrong"),journalDir=join(dir,"journal");
 for(const d of [identity,wrong,journalDir])await mkdir(d,{mode:0o700});
 for(const d of [identity,wrong]){keygen(["-o",join(d,"identity.txt")]);await chmod(join(d,"identity.txt"),0o600)}
 const recipient=keygen(["-y",join(identity,"identity.txt")]);
 const j=await openLocalJournal(journalDir,x);await j.close();
 const journal=await readFile(join(journalDir,"peos-e2e-12-1.jsonl")),cp=buildJournalCheckpoint(journal,x);
 const encrypt=createLocalAgeEncryptor(tools,digest),decrypt=createLocalAgeDecryptor(tools,digest,identity);
 const r=await encryptJournalCheckpoint(cp.manifestBytes,journal,x,cp.manifestSha256,{recipient,expectedRecipientSha256:hash(recipient),encrypt});
 assert.ok(!r.ciphertext.includes(journal));
 const recovered=await decryptJournalCheckpoint(r.ciphertext,x,cp.manifestSha256,r.ciphertextSha256,{decrypt});
 assert.deepEqual(recovered.journal,journal);assert.equal(recovered.recovered.operationalAdmission,"NOT_ATTESTED");
 await assert.rejects(createLocalAgeDecryptor(tools,digest,wrong)(r.ciphertext),/HOLD_LOCAL_AGE_DECRYPT/);
 const tampered=Buffer.from(r.ciphertext);tampered[tampered.length-1]^=1;
 await assert.rejects(decryptJournalCheckpoint(tampered,x,cp.manifestSha256,hash(tampered),{decrypt}),/HOLD_JOURNAL_DECRYPTION/);
 await assert.rejects(createLocalAgeEncryptor(tools,"0".repeat(64))(journal,recipient),/HOLD_LOCAL_AGE_ENCRYPT/);
 await chmod(join(identity,"identity.txt"),0o644);
 await assert.rejects(decrypt(r.ciphertext),/HOLD_LOCAL_AGE_DECRYPT/);
});
