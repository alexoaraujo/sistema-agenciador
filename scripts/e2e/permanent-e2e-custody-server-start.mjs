// Fail-closed startup for a persistent, independently hosted custody service.
// The ledger must already exist; this process never initializes or recreates it.
import {createPrivateKey,createPublicKey} from "node:crypto";
import {lstat,realpath,readFile} from "node:fs/promises";
import {isAbsolute,resolve} from "node:path";
import {isIP} from "node:net";
import {pathToFileURL} from "node:url";
import {openCustodyLedger} from "./permanent-e2e-custody-ledger.mjs";
import {createJournalB2ReadOnlyAdapter} from "./permanent-e2e-journal-b2-s3-readonly.mjs";
import {createCustodyPublisherService} from "./permanent-e2e-custody-service.mjs";
import {createCustodyPublisherHttpServer} from "./permanent-e2e-custody-http-server.mjs";
const need=v=>{if(!v)throw Error("REJECTED")};
const required=(e,k)=>{const v=e[k];need(typeof v==="string"&&v.length>0);return v};
async function privateKeyFile(path){
 need(isAbsolute(path)&&resolve(path)===path&&await realpath(path)===path);
 const st=await lstat(path),mode=st.mode&0o7777;
 need(st.isFile()&&!st.isSymbolicLink()&&st.nlink===1&&st.uid===process.getuid()&&(mode===0o400||mode===0o600)&&st.size>0&&st.size<=4096);
 return readFile(path,"utf8");
}
export async function startCustodyPublisherServer(e=process.env){
 let ledger;
 try{
  const origin=required(e,"PEOS_CUSTODY_ORIGIN"),originSha=required(e,"PEOS_CUSTODY_ORIGIN_SHA256");
  need(/^[a-f0-9]{64}$/.test(originSha));
  const privateKey=createPrivateKey(await privateKeyFile(required(e,"PEOS_CUSTODY_PRIVATE_KEY_FILE")));
  need(privateKey.asymmetricKeyType==="ed25519");
  const publicKey=createPublicKey(privateKey);
  ledger=openCustodyLedger(required(e,"PEOS_CUSTODY_LEDGER_DIR"));
  const b2=createJournalB2ReadOnlyAdapter({keyId:required(e,"PEOS_CUSTODY_B2_READ_KEY_ID"),applicationKey:required(e,"PEOS_CUSTODY_B2_READ_KEY")});
  const custodyConfig=JSON.parse(required(e,"PEOS_PERMANENT_E2E_CUSTODY_AUTHORIZATION"));
  const readScope=await b2.readScope("read");
  need(readScope?.result==="PASS_JOURNAL_B2_AUTHENTICATED_SCOPE_ONLY"&&readScope.mode==="read"&&readScope.keyIdSha256===custodyConfig.readerKeyIdSha256&&readScope.operationalAdmission==="NOT_ATTESTED"&&readScope.liveExecutionAuthorized===false);
  const handler=createCustodyPublisherService({
   origin,expectedOriginSha256:originSha,repositoryId:required(e,"PEOS_CUSTODY_REPOSITORY_ID"),
   ownerId:required(e,"PEOS_CUSTODY_OWNER_ID"),subject:required(e,"PEOS_CUSTODY_OIDC_SUBJECT"),
   githubReadToken:required(e,"PEOS_GITHUB_READ_TOKEN"),
   expectedE2E:required(e,"PEOS_PERMANENT_E2E_AUTHORIZATION"),
   expectedCustody:required(e,"PEOS_PERMANENT_E2E_CUSTODY_AUTHORIZATION"),
   publicKey,privateKey,ledger,...b2
  });
  const host=e.PEOS_CUSTODY_BIND_HOST??"127.0.0.1";
  const port=Number(e.PEOS_CUSTODY_PORT??"8080");
  need(isIP(host)!==0&&Number.isSafeInteger(port)&&port>=1&&port<=65535);
  const server=createCustodyPublisherHttpServer({handler,origin});
  await new Promise((resolveListen,reject)=>{
   const failed=error=>reject(error);
   server.once("error",failed);
   server.listen(port,host,()=>{server.off("error",failed);resolveListen()});
  });
  return Object.freeze({server,ledger});
 }catch{
  try{ledger?.close()}catch{}
  throw Error("HOLD_CUSTODY_PUBLISHER_STARTUP");
 }
}
async function main(){
 const {server,ledger}=await startCustodyPublisherServer();
 process.stdout.write("PEOS_CUSTODY_SERVER_READY\n");
 let stopping=false;
 const stop=()=>{
  if(stopping)return;stopping=true;
  server.close(()=>{try{ledger.close()}catch{}});
 };
 process.once("SIGTERM",stop);process.once("SIGINT",stop);
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 main().catch(()=>{process.stderr.write("HOLD_CUSTODY_PUBLISHER_STARTUP\n");process.exitCode=1});
}
