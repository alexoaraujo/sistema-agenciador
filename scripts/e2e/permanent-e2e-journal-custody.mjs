// Manifesto de checkpoint do journal. Sem upload, B2, credenciais ou CLI.
// A referência mais recente deve ser recuperada de custódia independente;
// um manifesto e digest fornecidos juntos pelo mesmo arquivo não bastam.
import {createHash} from "node:crypto";
import {inspectJournal} from "./permanent-e2e-journal.mjs";
import {e2eScope as scope} from "./permanent-e2e-contract.mjs";
const need=v=>{if(!v)throw Error("JOURNAL_CUSTODY_REJECTED")};
const hash=b=>createHash("sha256").update(b).digest("hex");
const digest=v=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
const exact=(o,keys)=>o&&typeof o==="object"&&!Array.isArray(o)&&JSON.stringify(Object.keys(o).sort())===JSON.stringify([...keys].sort());
const canonical=o=>JSON.stringify(Object.fromEntries(Object.keys(o).sort().map(k=>[k,o[k]])));
const keys=["controller","candidate","deployment","runId","attempt"];
const fields=["version","purpose","repository",...keys,"journalSha256","journalSize","lastHash","nextSeq","previousManifestSha256","operationalAdmission"];
const binding=x=>{need(exact(x,keys));return Object.fromEntries(keys.map(k=>[k,x[k]]))};
function inspectManifest(bytes,x,expectedSha){
 need(Buffer.isBuffer(bytes)&&bytes.length>0&&bytes.length<=4096&&digest(expectedSha)&&hash(bytes)===expectedSha);
 const v=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));
 need(exact(v,fields)&&bytes.equals(Buffer.from(canonical(v)+"\n"))&&v.version===1&&v.purpose==="permanent-e2e-journal-checkpoint"&&v.repository===scope.repository&&v.operationalAdmission==="NOT_ATTESTED");
 need(Object.entries(binding(x)).every(([k,value])=>v[k]===value));
 need(digest(v.journalSha256)&&digest(v.lastHash)&&Number.isSafeInteger(v.journalSize)&&v.journalSize>0&&v.journalSize<=131072&&Number.isSafeInteger(v.nextSeq)&&v.nextSeq>=1&&v.nextSeq<=64);
 need(v.nextSeq===1?v.previousManifestSha256===null:digest(v.previousManifestSha256));
 return v;
}
function matchJournal(bytes,x,v){
 const state=inspectJournal(bytes,x);
 need(bytes.length===v.journalSize&&hash(bytes)===v.journalSha256&&state.lastHash===v.lastHash&&state.nextSeq===v.nextSeq);
 return state;
}
// Cada checkpoint após o primeiro exige prefixo byte a byte e referência
// independente ao manifesto anterior. Não aceita bifurcação ou rollback.
export function buildJournalCheckpoint(bytes,x,previous=null){
 try{
  const b=binding(x),state=inspectJournal(bytes,b);
  let previousManifestSha256=null;
  if(previous!==null){
   need(exact(previous,["manifestBytes","journalBytes","expectedManifestSha256"]));
   const p=inspectManifest(previous.manifestBytes,b,previous.expectedManifestSha256);
   matchJournal(previous.journalBytes,b,p);
   need(state.nextSeq>p.nextSeq&&bytes.length>p.journalSize&&bytes.subarray(0,p.journalSize).equals(previous.journalBytes));
   previousManifestSha256=previous.expectedManifestSha256;
  }else need(state.nextSeq===1);
  const manifest={version:1,purpose:"permanent-e2e-journal-checkpoint",repository:scope.repository,...b,journalSha256:hash(bytes),journalSize:bytes.length,lastHash:state.lastHash,nextSeq:state.nextSeq,previousManifestSha256,operationalAdmission:"NOT_ATTESTED"};
  const manifestBytes=Buffer.from(canonical(manifest)+"\n");
  return Object.freeze({manifestBytes,manifestSha256:hash(manifestBytes)});
 }catch{throw Error("HOLD_JOURNAL_CHECKPOINT_BUILD")}
}
// O digest esperado é a referência de cabeça mais recente, não um digest
// calculado pelo consumidor a partir do manifesto recebido.
export function recoverJournalCheckpoint(manifestBytes,journalBytes,x,expectedManifestSha256){
 try{
  const m=inspectManifest(manifestBytes,x,expectedManifestSha256);
  const state=matchJournal(journalBytes,x,m);
  return Object.freeze({result:"PASS_JOURNAL_CHECKPOINT_CONTRACT_ONLY",operationalAdmission:"NOT_ATTESTED",liveExecutionAuthorized:false,anchor:Object.freeze({lastHash:m.lastHash,nextSeq:m.nextSeq}),pendingFixtures:state.unresolved.length,auth0Pending:state.auth0Pending});
 }catch{throw Error("HOLD_JOURNAL_CHECKPOINT_RECOVERY")}
}
