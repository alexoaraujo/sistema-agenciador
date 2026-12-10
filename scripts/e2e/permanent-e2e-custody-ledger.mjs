// SQLite local do publicador independente: referência persistente, não serviço
// remoto provisionado. Requer filesystem local confiável e diretório exclusivo.
// Não protege contra restauração administrativa de uma cópia antiga do DB.
import {DatabaseSync} from "node:sqlite";
import {openSync,closeSync,fsyncSync,lstatSync,realpathSync,constants} from "node:fs";
import {isAbsolute,resolve,join} from "node:path";
import {createHash} from "node:crypto";
import {journalObjectKey} from "./permanent-e2e-journal-b2.mjs";
import {validateCustodyHeadValue} from "./permanent-e2e-custody-head-protocol.mjs";
const need=v=>{if(!v)throw Error("REJECTED")};
const canonical=v=>JSON.stringify(v,(_,o)=>o&&typeof o==="object"&&!Array.isArray(o)?Object.fromEntries(Object.keys(o).sort().map(k=>[k,o[k]])):o);
const hash=v=>createHash("sha256").update(v).digest("hex");
const SCHEMA="CREATE TABLE custody_ledger (binding TEXT NOT NULL, seq INTEGER NOT NULL CHECK(seq BETWEEN 1 AND 64), previous_digest TEXT NOT NULL, head TEXT NOT NULL, digest TEXT NOT NULL, PRIMARY KEY(binding,seq)) STRICT, WITHOUT ROWID";
const RESERVATIONS="CREATE TABLE custody_reservations (binding TEXT NOT NULL, seq INTEGER NOT NULL CHECK(seq BETWEEN 1 AND 64), body TEXT NOT NULL, digest TEXT NOT NULL, PRIMARY KEY(binding,seq)) STRICT, WITHOUT ROWID";
function validateReservation(binding,expected,r){
 validateCustodyHeadValue(binding,expected);
 need(r&&Object.keys(r).sort().join(",")==="ciphertextSha256,ciphertextSize,key,manifestSha256,nextSeq");
 need(r.nextSeq===(expected?.nextSeq??0)+1&&r.nextSeq<=64&&/^[a-f0-9]{64}$/.test(r.manifestSha256)&&/^[a-f0-9]{64}$/.test(r.ciphertextSha256)&&Number.isSafeInteger(r.ciphertextSize)&&r.ciphertextSize>32&&r.ciphertextSize<=262144&&r.key===journalObjectKey(binding,r.nextSeq,r.manifestSha256));
 need(!expected||expected.manifestSha256!==r.manifestSha256);
}
function rootCheck(root){
 need(typeof root==="string"&&isAbsolute(root)&&resolve(root)===root&&realpathSync(root)===root);
 const d=lstatSync(root);need(d.isDirectory()&&!d.isSymbolicLink()&&d.uid===process.getuid()&&(d.mode&0o7777)===0o700);
}
function fileCheck(file){
 const d=lstatSync(file);need(d.isFile()&&!d.isSymbolicLink()&&d.nlink===1&&d.uid===process.getuid()&&(d.mode&0o7777)===0o600);
 return d;
}
function syncDirectory(root){const fd=openSync(root,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);try{fsyncSync(fd)}finally{closeSync(fd)}}
function configure(db){
 db.exec("PRAGMA trusted_schema=OFF; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL;");
 need(db.prepare("PRAGMA journal_mode").get().journal_mode==="delete");
 need(db.prepare("PRAGMA synchronous").get().synchronous===2);
}
function schemaCheck(db){
 const rows=db.prepare("SELECT type,name,sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%'").all();
 need(rows.length===2&&rows.some(r=>r.type==="table"&&r.name==="custody_ledger"&&r.sql===SCHEMA)&&rows.some(r=>r.type==="table"&&r.name==="custody_reservations"&&r.sql===RESERVATIONS));
 need(db.prepare("PRAGMA user_version").get().user_version===2);
}
const pathFor=root=>join(root,"custody.sqlite");
// Explicit one-time initialization. Never silently recreate a lost ledger.
export function initializeCustodyLedger(root){
 let db;
 try{
  rootCheck(root);const path=pathFor(root);
  const fd=openSync(path,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);
  closeSync(fd);
  db=new DatabaseSync(path);configure(db);
  db.exec("BEGIN IMMEDIATE;"+SCHEMA+";"+RESERVATIONS+"; PRAGMA user_version=2; COMMIT;");
  schemaCheck(db);db.close();db=undefined;
  fileCheck(path);syncDirectory(root);
  return Object.freeze({result:"PASS_CUSTODY_LEDGER_INITIALIZATION_ONLY",operationalAdmission:"NOT_ATTESTED"});
 }catch{try{db?.close()}catch{}throw Error("HOLD_CUSTODY_LEDGER_INITIALIZATION")}
}
export function openCustodyLedger(root){
 let db;
 try{
  rootCheck(root);const path=pathFor(root),identity=fileCheck(path);
  db=new DatabaseSync(path);configure(db);schemaCheck(db);
  const current=fileCheck(path);need(current.dev===identity.dev&&current.ino===identity.ino);
  let closed=false,broken=false;
  const stable=()=>{need(!closed&&!broken);rootCheck(root);const d=fileCheck(path);need(d.dev===identity.dev&&d.ino===identity.ino)};
  const lookup=db.prepare("SELECT seq,previous_digest,head,digest FROM custody_ledger WHERE binding=? ORDER BY seq LIMIT 65");
  const insert=db.prepare("INSERT INTO custody_ledger(binding,seq,previous_digest,head,digest) VALUES(?,?,?,?,?)");
  const reservationFor=db.prepare("SELECT body,digest FROM custody_reservations WHERE binding=? AND seq=?");
  const verifyReservation=(binding,b,previous,expected,candidate)=>{
   const row=reservationFor.get(b,candidate.nextSeq);
   need(row&&typeof row.body==="string"&&Buffer.byteLength(row.body)<=4096);
   const r=JSON.parse(row.body);validateReservation(binding,expected,r);
   need(canonical(r)===row.body&&row.digest===hash(canonical({binding:b,previous,body:row.body})));
   need(r.nextSeq===candidate.nextSeq&&r.manifestSha256===candidate.manifestSha256&&r.key===candidate.reference.key&&r.ciphertextSha256===candidate.reference.ciphertextSha256&&r.ciphertextSize===candidate.reference.ciphertextSize);
  };
  const state=binding=>{
   validateCustodyHeadValue(binding,null);const b=canonical(binding),rows=lookup.all(b);
   need(rows.length<=64);let previous="0".repeat(64),head=null;
   for(const [i,r] of rows.entries()){
    need(r.seq===i+1&&r.previous_digest===previous&&typeof r.head==="string"&&Buffer.byteLength(r.head)<=8192);
    const v=JSON.parse(r.head);validateCustodyHeadValue(binding,v);
    need(v!==null&&v.nextSeq===r.seq&&canonical(v)===r.head&&(!head||head.manifestSha256!==v.manifestSha256));
    verifyReservation(binding,b,previous,head,v);
    const digest=hash(canonical({binding:b,seq:r.seq,previousDigest:previous,head:r.head}));
    need(digest===r.digest);head=v;previous=digest;
   }
   return {b,head,previous};
  };
  return Object.freeze({
   read(binding){try{stable();return state(binding).head}catch{broken=true;throw Error("HOLD_CUSTODY_LEDGER_READ")}},
   reserveUpload(binding,expected,reservation){
    let transaction=false;
    try{
     stable();validateReservation(binding,expected,reservation);
     db.exec("BEGIN IMMEDIATE");transaction=true;
     const s=state(binding);need(canonical(s.head)===canonical(expected));
     const body=canonical(reservation),digest=hash(canonical({binding:s.b,previous:s.previous,body}));
     need(db.prepare("INSERT INTO custody_reservations(binding,seq,body,digest) VALUES(?,?,?,?)").run(s.b,reservation.nextSeq,body,digest).changes===1);
     db.exec("COMMIT");transaction=false;stable();syncDirectory(root);
     return Object.freeze({result:"PASS_UPLOAD_RESERVATION_CONTRACT_ONLY",operationalAdmission:"NOT_ATTESTED",reservation:structuredClone(reservation)});
    }catch{
     if(transaction)try{db.exec("ROLLBACK")}catch{}
     broken=true;throw Error("HOLD_CUSTODY_UPLOAD_RESERVATION");
    }
   },
   compareAndSet(binding,expected,candidate){
    let transaction=false;
    try{
     stable();validateCustodyHeadValue(binding,expected);validateCustodyHeadValue(binding,candidate);
     need(candidate!==null&&candidate.nextSeq===(expected?.nextSeq??0)+1&&(!expected||candidate.manifestSha256!==expected.manifestSha256));
     db.exec("BEGIN IMMEDIATE");transaction=true;
     const s=state(binding);need(canonical(s.head)===canonical(expected));
     verifyReservation(binding,s.b,s.previous,expected,candidate);
     const body=canonical(candidate),seq=candidate.nextSeq,digest=hash(canonical({binding:s.b,seq,previousDigest:s.previous,head:body}));
     need(insert.run(s.b,seq,s.previous,body,digest).changes===1);
     db.exec("COMMIT");transaction=false;
     stable();syncDirectory(root);
     need(canonical(state(binding).head)===body);
     return structuredClone(candidate);
    }catch{
     if(transaction)try{db.exec("ROLLBACK")}catch{}
     broken=true;throw Error("HOLD_CUSTODY_LEDGER_CAS");
    }
   },
   close(){if(!closed){closed=true;db.close()}}
  });
 }catch{try{db?.close()}catch{}throw Error("HOLD_CUSTODY_LEDGER_OPEN")}
}
