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
export async function openPreparedCustody(e=process.env){
 try{
  const x=verifyPreparedE2EDispatch(e),checkout=x.controller;
  const raw=e[custodyAuthorizationVariable];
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
    const before=await configGuard();
    need(before.result==="PASS_E2E_CONFIGURATION_GUARD_ONLY"&&before.liveExecutionAuthorized===false);
    const remote=await readProtectedCustodyAuthorization(e,checkout,x);
    const c=verifyPreparedCustodyConfig(e,x,raw,remote,Date.now());
    need(c.writer.applicationKey===cfg.writer.applicationKey&&c.reader.applicationKey===cfg.reader.applicationKey);
   }catch{failed=true;throw Error("HOLD_PREPARED_CUSTODY_GUARD")}
  };
  const issuer=createPreparedOidcIssuer(e,checkout,x,{guard});
  const binding=Object.freeze(Object.fromEntries(["controller","candidate","deployment","runId","attempt"].map(k=>[k,x[k]])));
  const adapters=(mode,credentials)=>async(b,seq,manifest)=>createJournalAwsCli(e,checkout,x,seq,manifest,{mode,credentials,expectedImageId:cfg.expectedImageId,guard});
  // Nenhum callback de transporte ou criptografia vindo do chamador.
  await guard();
  return await openSignedCustodiedJournal(directory,binding,{guard,origin:cfg.origin,expectedOriginSha256:cfg.expectedOriginSha256,publicKey:cfg.publicKey,expectedPublicKeySha256:cfg.expectedPublicKeySha256,getIdentityToken:issuer,createWriterAdapters:adapters("write",cfg.writer),createReaderAdapters:adapters("read",cfg.reader),recipient:cfg.recipient,expectedRecipientSha256:cfg.expectedRecipientSha256,encrypt:createLocalAgeEncryptor(toolchain,age)});
 }catch{throw Error("HOLD_PREPARED_CUSTODY")}
}
