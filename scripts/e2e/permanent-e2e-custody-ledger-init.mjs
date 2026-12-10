// Explicit one-time ledger initialization. Never resets or replaces an existing DB.
import {mkdir,lstat,realpath} from "node:fs/promises";
import {isAbsolute,resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {initializeCustodyLedger} from "./permanent-e2e-custody-ledger.mjs";
const need=v=>{if(!v)throw Error("REJECTED")};
export async function initializeCustodyLedgerDirectory(path){
 try{
  need(typeof path==="string"&&isAbsolute(path)&&resolve(path)===path);
  try{await mkdir(path,{mode:0o700})}catch(e){if(e?.code!=="EEXIST")throw e}
  const st=await lstat(path);
  need(st.isDirectory()&&!st.isSymbolicLink()&&st.uid===process.getuid()&&(st.mode&0o7777)===0o700&&await realpath(path)===path);
  return initializeCustodyLedger(path);
 }catch{throw Error("HOLD_CUSTODY_LEDGER_EXPLICIT_INITIALIZATION")}
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 try{
  need(process.argv[2]==="--initialize-custody-ledger");
  const result=await initializeCustodyLedgerDirectory(process.env.PEOS_CUSTODY_LEDGER_DIR);
  process.stdout.write(result.result+"\n");
 }catch{process.stderr.write("HOLD_CUSTODY_LEDGER_EXPLICIT_INITIALIZATION\n");process.exitCode=1}
}
