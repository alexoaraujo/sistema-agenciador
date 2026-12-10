// Journal local append-only, sincronizado. Não constitui custódia remota.
import {createHash} from "node:crypto";
import {open,lstat,realpath} from "node:fs/promises";
import {constants} from "node:fs";
import {isAbsolute,join,resolve} from "node:path";
import {resources} from "./permanent-e2e-contract.mjs";
const need=v=>{if(!v)throw Error("JOURNAL_REJECTED")};
const digest=v=>createHash("sha256").update(v).digest("hex");
const uuid=v=>typeof v==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
const exact=(v,keys)=>v&&typeof v==="object"&&!Array.isArray(v)&&JSON.stringify(Object.keys(v).sort())===JSON.stringify([...keys].sort());
const canonical=v=>JSON.stringify(v,(_,x)=>x&&typeof x==="object"&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);
const validId=v=>Number.isSafeInteger(v)&&v>0;
const bindingKeys=["controller","candidate","deployment","runId","attempt"];
function binding(x){
 need(exact(x,bindingKeys)&&/^[a-f0-9]{40}$/.test(x.controller)&&/^[a-f0-9]{40}$/.test(x.candidate)&&/^dpl_[A-Za-z0-9]+$/.test(x.deployment)&&validId(x.runId)&&validId(x.attempt));
 return canonical(x);
}
const fields={companies:["name","city","uf"],drivers:["name"],vehicles:["driver_id","kind","capacity_kg","plate"],loads:["company_id","origin","destination","cargo","weight_kg","vehicle_kind","pickup_at","delivery_due_at"],freights:["load_id","driver_id","vehicle_id","freight_cents","commission_cents","commission_payer"]};
function safeValue(v){return typeof v==="string"&&v.length<=300&&!/[\u0000-\u001f\u007f]/.test(v)||Number.isSafeInteger(v)&&v>=0}
function apply(state,e,x){
 const label=new RegExp("^PEOS E2E "+x.runId+"-"+x.attempt+"-[a-f0-9]{16}$");
 const marker=new RegExp("^peos-"+x.runId+"-"+x.attempt+"-[a-f0-9]{32}$");
 if(e?.phase?.startsWith("AUTH0_")){
  const base=["phase","marker","email","connection"],hasId=e.phase!=="AUTH0_CREATE_INTENT";
  need(exact(e,hasId?[...base,"userId"]:base)&&marker.test(e.marker)&&typeof e.email==="string"&&e.email.length<=254&&e.email.startsWith(e.marker+"@")&&/^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$/.test(e.email.split("@")[1]??"")&&/^[A-Za-z0-9_-]{1,100}$/.test(e.connection));
  const old=state.auth0;
  if(e.phase==="AUTH0_CREATE_INTENT"){need(!old);state.auth0={...e};return}
  need(old&&old.marker===e.marker&&old.email===e.email&&old.connection===e.connection&&/^auth0\|[A-Za-z0-9_-]{1,200}$/.test(e.userId));
  if(e.phase==="AUTH0_CREATED")need(old.phase==="AUTH0_CREATE_INTENT");
  else if(e.phase==="AUTH0_DELETED_AND_ABSENT")need(["AUTH0_CREATE_INTENT","AUTH0_CREATED"].includes(old.phase)&&(!old.userId||old.userId===e.userId));
  else need(false);
  state.auth0={...e};return;
 }
 need(resources.includes(e?.resource)&&typeof e.label==="string"&&label.test(e.label));
 const old=state.fixtures[e.resource];
 if(e.phase==="CREATE_INTENT"){
  need(exact(e,["phase","resource","label","fixture"])&&!old&&exact(e.fixture,fields[e.resource])&&Object.values(e.fixture).every(safeValue));
  if(e.resource==="companies")need(e.fixture.name===e.label);
  if(e.resource==="drivers")need(e.fixture.name===e.label+" driver");
  if(e.resource==="vehicles")need(e.fixture.driver_id===state.fixtures.drivers?.id&&/^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/.test(e.fixture.plate));
  if(e.resource==="loads")need(e.fixture.company_id===state.fixtures.companies?.id&&e.fixture.cargo===e.label+" cargo");
  if(e.resource==="freights")need(["loads","drivers","vehicles"].every(r=>e.fixture[r.slice(0,-1)+"_id"]===state.fixtures[r]?.id));
  state.fixtures[e.resource]={...e};return;
 }
 need(exact(e,["phase","resource","label","id"])&&old&&old.label===e.label&&uuid(e.id));
 if(e.phase==="CREATED")need(old.phase==="CREATE_INTENT"&&!Object.values(state.fixtures).some(r=>r.id===e.id));
 else if(e.phase==="ARCHIVED_OR_CANCELLED")need(old.phase==="CREATED"&&old.id===e.id);
 else need(false);
 state.fixtures[e.resource]={...old,...e};
}
export function inspectJournal(bytes,x){
 const b=binding(x);
 need(Buffer.isBuffer(bytes)&&bytes.length>0&&bytes.length<=131072&&bytes.at(-1)===10);
 const lines=new TextDecoder("utf-8",{fatal:true}).decode(bytes).slice(0,-1).split("\n");
 need(lines.length<=64);
 const state={fixtures:{},auth0:null};let prev="0".repeat(64);
 for(const [i,line] of lines.entries()){
  const r=JSON.parse(line);
  need(exact(r,["seq","previous","binding","event","hash"])&&canonical(r)===line&&r.seq===i&&r.previous===prev&&r.binding===b);
  const {hash,...payload}=r;need(hash===digest(canonical(payload)));
  if(i===0)need(exact(r.event,["phase"])&&r.event.phase==="HEADER");
  else apply(state,r.event,x);
  prev=hash;
 }
 const unresolved=Object.entries(state.fixtures).filter(([,v])=>v.phase!=="ARCHIVED_OR_CANCELLED").map(([resource,v])=>({resource,...v}));
 return {state,lastHash:prev,nextSeq:lines.length,unresolved,auth0Pending:state.auth0!==null&&state.auth0.phase!=="AUTH0_DELETED_AND_ABSENT"};
}
function line(x,seq,previous,event){
 const payload={seq,previous,binding:binding(x),event};
 return Buffer.from(canonical({...payload,hash:digest(canonical(payload))})+"\n");
}
export async function openLocalJournal(directory,x){
 try{
  binding(x);
  need(isAbsolute(directory)&&resolve(directory)===directory&&await realpath(directory)===directory);
  const st=await lstat(directory);need(st.isDirectory()&&!st.isSymbolicLink()&&st.uid===process.getuid()&&(st.mode&0o777)===0o700);
  const path=join(directory,"peos-e2e-"+x.runId+"-"+x.attempt+".jsonl");
  const f=await open(path,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);
  let bytes=line(x,0,"0".repeat(64),{phase:"HEADER"}),busy=false,closed=false,broken=false;
  try{await f.writeFile(bytes);await f.sync();const d=await open(directory,constants.O_RDONLY|constants.O_DIRECTORY);try{await d.sync()}finally{await d.close()}}catch{await f.close();throw Error()}
  return Object.freeze({
   append:async event=>{
    need(!closed&&!busy&&!broken);busy=true;
    try{
     const prior=inspectJournal(bytes,x),next=line(x,prior.nextSeq,prior.lastHash,event),candidate=Buffer.concat([bytes,next]);
     inspectJournal(candidate,x);
     const wrote=await f.write(next);need(wrote.bytesWritten===next.length);await f.sync();bytes=candidate;
     return Object.freeze({result:"PASS_LOCAL_JOURNAL_FSYNC_ONLY",hash:inspectJournal(bytes,x).lastHash});
    }catch{broken=true;throw Error("HOLD_LOCAL_JOURNAL_APPEND")}finally{busy=false}
   },
   inspect:()=>{need(!broken&&!busy);return inspectJournal(bytes,x)},
   snapshotBytes:()=>{need(!closed&&!broken&&!busy);inspectJournal(bytes,x);return Buffer.from(bytes)},
   close:async()=>{need(!busy&&!closed);closed=true;await f.close()}
  });
 }catch{throw Error("HOLD_LOCAL_JOURNAL_OPEN")}
}

// Recuperação somente leitura. A âncora deve vir de custódia independente;
// derivá-la do próprio arquivo não comprova ausência de truncamento.
export async function readAnchoredLocalJournal(directory,x,anchor){
 try{
  binding(x);
  need(exact(anchor,["lastHash","nextSeq"])&&typeof anchor.lastHash==="string"&&/^[a-f0-9]{64}$/.test(anchor.lastHash)&&validId(anchor.nextSeq)&&anchor.nextSeq<=64);
  need(isAbsolute(directory)&&resolve(directory)===directory&&await realpath(directory)===directory);
  const d=await lstat(directory);need(d.isDirectory()&&!d.isSymbolicLink()&&d.uid===process.getuid()&&(d.mode&0o7777)===0o700);
  const path=join(directory,"peos-e2e-"+x.runId+"-"+x.attempt+".jsonl");
  const f=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  try{
   const st=await f.stat({bigint:true});
   need(st.isFile()&&st.uid===BigInt(process.getuid())&&(st.mode&0o7777n)===0o600n&&st.nlink===1n&&st.size>0n&&st.size<=131072n);
   const size=Number(st.size),bytes=Buffer.alloc(size+1);let offset=0;
   while(offset<bytes.length){
    const {bytesRead}=await f.read(bytes,offset,bytes.length-offset,offset);
    if(bytesRead===0)break;
    offset+=bytesRead;
   }
   const after=await f.stat({bigint:true}),named=await lstat(path,{bigint:true});
   const stable=["dev","ino","size","mode","uid","gid","nlink","mtimeNs","ctimeNs"];
   need(offset===size&&stable.every(k=>st[k]===after[k]&&st[k]===named[k]));
   const snapshot=inspectJournal(bytes.subarray(0,size),x);
   need(snapshot.lastHash===anchor.lastHash&&snapshot.nextSeq===anchor.nextSeq);
   return Object.freeze({...snapshot,result:"PASS_ANCHORED_LOCAL_JOURNAL_READ_ONLY",operationalAdmission:"NOT_ATTESTED"});
  }finally{await f.close()}
 }catch{throw Error("HOLD_ANCHORED_LOCAL_JOURNAL_READ")}
}
