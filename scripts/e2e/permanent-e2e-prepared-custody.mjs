// Adaptadores concretos de custódia, ainda sem entrypoint de workflow live.
// A autorização independente do Environment deve existir antes de abrir journal.
import {createHash} from "node:crypto";
import {open,lstat,realpath} from "node:fs/promises";
import {constants} from "node:fs";
import {join,isAbsolute,resolve} from "node:path";
import {verifyPreparedE2EDispatch} from "./permanent-e2e-executor.mjs";
import {readE2EPrerequisites,createE2EConfigurationGuard,readProtectedCustodyAuthorization} from "./permanent-e2e-preflight.mjs";
import {verifyPreparedCustodyConfig,custodyAuthorizationVariable} from "./permanent-e2e-custody-config.mjs";
import {verifySealedToolchain} from "./permanent-probe-orchestration.mjs";
import {createPreparedOidcIssuer} from "./permanent-e2e-oidc-issuer.mjs";
import {createLocalAgeEncryptor} from "./permanent-e2e-journal-age.mjs";
import {createJournalAwsCli} from "./permanent-e2e-journal-aws-cli.mjs";
import {openSignedCustodiedJournal} from "./permanent-e2e-journal-signed-coordinator.mjs";
import {createPreparedAuditReader} from "./permanent-e2e-audit-subprocess.mjs";
import {verifyAuditConnection} from "./permanent-e2e-audit-adapter.mjs";
import {exercisePermanentBrowserCore} from "./permanent-e2e-browser-core.mjs";
import {createE2ETimeBudget} from "./permanent-e2e-time-budget.mjs";
const need=v=>{if(!v)throw Error("REJECTED")};
const hash=b=>createHash("sha256").update(b).digest("hex");
async function privateDir(d,root=false){
 need(typeof d==="string"&&isAbsolute(d)&&resolve(d)===d&&await realpath(d)===d);
 const st=await lstat(d);need(st.isDirectory()&&!st.isSymbolicLink()&&st.uid===process.getuid()&&(root?(st.mode&0o7022)===0:(st.mode&0o7777)===0o700));
}
async function readAgeDigest(directory,expected){
 const fd=await open(join(directory,"manifest.json"),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 try{
  const st=await fd.stat();need(st.isFile()&&st.size>0&&st.size<=16384&&st.nlink===1);
  const bytes=Buffer.alloc(st.size+1);let offset=0;
  while(offset<bytes.length){const r=await fd.read(bytes,offset,bytes.length-offset,offset);if(!r.bytesRead)break;offset+=r.bytesRead}
  need(offset===st.size&&hash(bytes.subarray(0,offset))===expected);
  const age=JSON.parse(bytes.subarray(0,offset).toString("utf8")).files.age;
  need(/^[a-f0-9]{64}$/.test(age));return age;
 }finally{await fd.close()}
}
async function prepare(e){
 try{
  const x=verifyPreparedE2EDispatch(e),checkout=x.controller;
  const raw=e[custodyAuthorizationVariable],budget=createE2ETimeBudget(e,x);
  const initial=await readProtectedCustodyAuthorization(e,checkout,x);
  const cfg=verifyPreparedCustodyConfig(e,x,raw,initial,Date.now());
  const r=await readE2EPrerequisites(e,checkout,x);
  need(r.result==="PASS_E2E_PREREQUISITES_CONFIGURATION_ONLY"&&r.liveExecutionAuthorized===false);
  const toolchain=join(e.RUNNER_TEMP,"peos-permanent-e2e-toolchain"),directory=join(e.RUNNER_TEMP,"peos-permanent-e2e-private-"+x.runId+"-"+x.attempt);
  await privateDir(e.RUNNER_TEMP,true);await privateDir(toolchain);await privateDir(directory);
  const sealed=await verifySealedToolchain(toolchain,e,x);need(sealed.manifestSha===cfg.toolchainManifestSha256);
  const age=await readAgeDigest(toolchain,sealed.manifestSha);
  const configGuard=createE2EConfigurationGuard(e,checkout,x);
  let failed=false;
  const guard=async()=>{
   try{
    need(!failed);
    await budget.runGuard(async()=>{
    const before=await configGuard();
    need(before.result==="PASS_E2E_CONFIGURATION_GUARD_ONLY"&&before.liveExecutionAuthorized===false);
    const remote=await readProtectedCustodyAuthorization(e,checkout,x);
    const c=verifyPreparedCustodyConfig(e,x,raw,remote,Date.now());
    need(c.writer.applicationKey===cfg.writer.applicationKey&&c.reader.applicationKey===cfg.reader.applicationKey);
    });
    // Maior timeout do adaptador de auditoria: 90s. Não consumir reserva.
    budget.requireRemaining(90000);
   }catch{failed=true;throw Error("HOLD_PREPARED_CUSTODY_GUARD")}
  };
  const issuer=createPreparedOidcIssuer(e,checkout,x,{guard});
  const binding=Object.freeze(Object.fromEntries(["controller","candidate","deployment","runId","attempt"].map(k=>[k,x[k]])));
  const adapters=(mode,credentials)=>async(b,seq,manifest)=>createJournalAwsCli(e,checkout,x,seq,manifest,{mode,credentials,expectedImageId:cfg.expectedImageId,guard});
  // Nenhum callback de transporte ou criptografia vindo do chamador.
  await guard();
  const openJournal=async()=>openSignedCustodiedJournal(directory,binding,{guard,origin:cfg.origin,expectedOriginSha256:cfg.expectedOriginSha256,publicKey:cfg.publicKey,expectedPublicKeySha256:cfg.expectedPublicKeySha256,getIdentityToken:issuer,createWriterAdapters:adapters("write",cfg.writer),createReaderAdapters:adapters("read",cfg.reader),recipient:cfg.recipient,expectedRecipientSha256:cfg.expectedRecipientSha256,encrypt:createLocalAgeEncryptor(toolchain,age)});
  return Object.freeze({x,guard,issuer,openJournal});
 }catch{throw Error("HOLD_PREPARED_CUSTODY")}
}

// Mantém o contrato de abertura original. Não é uma CLI.
export async function openPreparedCustody(e=process.env){
 try{return await (await prepare(e)).openJournal()}catch{throw Error("HOLD_PREPARED_CUSTODY")}
}
// Composição fixa: somente o Browser é fornecido pelo futuro launcher.
// O resultado permanece componente, sem certificação ou publicação de status.
export async function exercisePreparedBrowserCore(browser,e=process.env){
 let journal;
 try{
  const {x,guard,issuer,openJournal}=await prepare(e);
  need(browser&&typeof browser.newContext==="function");
  verifyAuditConnection(e.PEOS_PERMANENT_AUDIT_DATABASE_URL);
  const auditRead=await createPreparedAuditReader(e,x.controller,x,{guard});
  const getToken=()=>issuer("https://github.com/alexoaraujo");
  const establish=async context=>{
   await guard();
   need(typeof context?.cookies==="function"&&typeof context.newCDPSession==="function"&&typeof context.request?.fetch==="function");
   const cookies=await context.cookies();need(Array.isArray(cookies)&&cookies.length===0);
   await guard();
  };
  journal=await openJournal();
  const result=await exercisePermanentBrowserCore(e,x.controller,x,{browser,guard,establish,getToken,journal:async event=>{
   const receipt=await journal.append(event);
   need(receipt?.result==="PASS_CUSTODIED_JOURNAL_CONTRACT_ONLY"&&receipt.operationalAdmission==="NOT_ATTESTED"&&receipt.liveExecutionAuthorized===false);
  },auditRead});
  need(result.result==="PASS_PERMANENT_BROWSER_CORE_COMPONENT_ONLY"&&result.operationalAdmission==="NOT_ATTESTED"&&result.liveExecutionAuthorized===false);
  await guard();
  return result;
 }catch{throw Error("HOLD_PREPARED_BROWSER_CORE")}
 finally{if(journal)try{await journal.close()}catch{throw Error("HOLD_PREPARED_BROWSER_CORE_CLEANUP")}}
}
