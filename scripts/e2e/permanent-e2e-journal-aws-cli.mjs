// AWS CLI concreto, restrito ao checkpoint aprovado e à imagem auditada.
// Não possui entrypoint, workflow ou concessão de autorização operacional.
import {createHash,randomBytes} from "node:crypto";
import {spawnSync} from "node:child_process";
import {mkdtemp,writeFile,readFile,rm,lstat,realpath,chmod} from "node:fs/promises";
import {join,isAbsolute,resolve} from "node:path";
import {journalB2Scope as s,journalObjectKey} from "./permanent-e2e-journal-b2.mjs";
import {readJournalB2Scope} from "./permanent-e2e-journal-b2-readback.mjs";
import {verifyE2EExecutor,verifyE2EAuthorization} from "./permanent-e2e-contract.mjs";
export function auditedAwsImage(env,expected){
 need(typeof expected==="string"&&/^sha256:[a-f0-9]{64}$/.test(expected)&&env.AGENCY_AWS_IMAGE_ID===expected);
 return expected;
}
const need=v=>{if(!v)throw Error("REJECTED")};
const exact=(o,keys)=>o&&typeof o==="object"&&!Array.isArray(o)&&Object.keys(o).sort().join(",")===[...keys].sort().join(",");
const hash=(b,algo="sha256",encoding="hex")=>createHash(algo).update(b).digest(encoding);
const version=v=>typeof v==="string"&&v.length>0&&v.length<=1024&&v!=="null"&&!v.startsWith("-")&&/^[A-Za-z0-9._~+=/-]+$/.test(v);
const secret=v=>typeof v==="string"&&v.length>0&&v.length<=8192&&/^[\x21-\x7e]+$/.test(v)&&!v.includes(":");
const safeEnv=Object.freeze({PATH:"/usr/bin:/bin",HOME:"/nonexistent",LANG:"C",LC_ALL:"C"});
const HEADER=Buffer.from("age-encryption.org/v1\n");
function binding(x){return Object.fromEntries(["controller","candidate","deployment","runId","attempt"].map(k=>[k,x[k]]))}
export function journalAwsArguments(mode,operation,x,seq,manifest,args,bytes,now){
 const key=journalObjectKey(binding(x),seq,manifest);
 need(args?.bucket===s.bucket&&args.key===key);
 const base=["--no-cli-pager","--endpoint-url",s.endpoint,"--region",s.region,"--output","json","s3api"];
 if(mode==="write"&&operation==="put-object"){
  need(exact(args,["bucket","key","contentMD5","objectLockMode","objectLockRetainUntilDate"])&&Buffer.isBuffer(bytes)&&bytes.length>32&&bytes.length<=262144&&bytes.subarray(0,HEADER.length).equals(HEADER)&&args.contentMD5===hash(bytes,"md5","base64")&&args.objectLockMode==="COMPLIANCE");
  const until=Date.parse(args.objectLockRetainUntilDate);
  need(Number.isFinite(now)&&Number.isFinite(until)&&until-now>=s.retentionDays*86400000&&until-now<=(s.retentionDays*86400000+120000));
  return [...base,operation,"--bucket",s.bucket,"--key",key,"--body","/custody.age","--content-md5",args.contentMD5,"--object-lock-mode","COMPLIANCE","--object-lock-retain-until-date",args.objectLockRetainUntilDate];
 }
 need(mode==="read"&&["get-object","get-object-retention"].includes(operation)&&exact(args,["bucket","key","versionId"])&&version(args.versionId)&&bytes===undefined);
 return [...base,operation,"--bucket",s.bucket,"--key",key,"--version-id",args.versionId,...(operation==="get-object"?["--range","bytes=0-262143","/custody.age"]:[])];
}
function docker(args,env=safeEnv){
 const r=spawnSync("/usr/bin/docker",["--host","unix:///var/run/docker.sock",...args],{env,timeout:45000,maxBuffer:65536,stdio:["ignore","pipe","ignore"],encoding:"utf8",shell:false});
 need(!r.error&&r.status===0&&r.signal===null&&typeof r.stdout==="string");return r.stdout;
}
async function privateRoot(e,x){
 const root=join(e.RUNNER_TEMP,"peos-permanent-e2e-private-"+x.runId+"-"+x.attempt);
 need(typeof e.RUNNER_TEMP==="string"&&isAbsolute(root)&&resolve(root)===root&&await realpath(root)===root&&/^\/[A-Za-z0-9_./-]+$/.test(root));
 const d=await lstat(root);need(d.isDirectory()&&!d.isSymbolicLink()&&d.uid===process.getuid()&&(d.mode&0o7777)===0o700);return root;
}
export function createJournalAwsCli(e,checkout,x,seq,manifest,{mode,credentials,expectedImageId,guard,clock=Date.now}={}){
 need(["write","read"].includes(mode)&&secret(credentials?.keyId)&&secret(credentials?.applicationKey)&&/^sha256:[a-f0-9]{64}$/.test(expectedImageId)&&typeof guard==="function");
 const raw=e.PEOS_PERMANENT_E2E_AUTHORIZATION,auth=Object.freeze({...credentials});
 const check=async()=>{verifyE2EExecutor(e,checkout,x);verifyE2EAuthorization(raw,e.PEOS_PERMANENT_E2E_AUTHORIZATION,x,clock());await guard();verifyE2EAuthorization(raw,e.PEOS_PERMANENT_E2E_AUTHORIZATION,x,clock())};
 const readScope=async requested=>{need(requested===mode);await check();return readJournalB2Scope(mode,auth)};
 const run=async(operation,args,bytes)=>{
  let dir,name;
  try{
   const command=journalAwsArguments(mode,operation,x,seq,manifest,args,bytes,clock());
   await check();const scope=await readScope(mode);need(scope.keyIdSha256===hash(auth.keyId));
   const root=await privateRoot(e,x);
   const id=auditedAwsImage(e,expectedImageId);
   const image=JSON.parse(docker(["image","inspect",id]));
   need(Array.isArray(image)&&image.length===1&&image[0].Id===expectedImageId&&image[0].Os==="linux"&&image[0].Architecture==="amd64");
   dir=await mkdtemp(join(root,"b2-"));await chmod(dir,0o700);
   const path=join(dir,"object.age"),fileOperation=operation!=="get-object-retention";
   if(fileOperation)await writeFile(path,bytes??Buffer.alloc(0),{flag:"wx",mode:0o600});
   const env={...safeEnv,AWS_ACCESS_KEY_ID:auth.keyId,AWS_SECRET_ACCESS_KEY:auth.applicationKey,AWS_EC2_METADATA_DISABLED:"true",AWS_MAX_ATTEMPTS:"1",AWS_RETRY_MODE:"standard",AWS_PAGER:"",AWS_REQUEST_CHECKSUM_CALCULATION:"WHEN_REQUIRED",AWS_RESPONSE_CHECKSUM_VALIDATION:"WHEN_REQUIRED"};
   name="peos-e2e-b2-"+x.runId+"-"+x.attempt+"-"+randomBytes(12).toString("hex");
   await check();
   const out=docker(["run","--pull=never","--rm","--name",name,"--label","io.peos.permanent-e2e="+x.runId+"-"+x.attempt,"--platform","linux/amd64","--read-only","--tmpfs","/tmp:rw,noexec,nosuid,size=64m","--cap-drop=ALL","--security-opt=no-new-privileges","--ulimit","fsize=262144:262144","--user",process.getuid()+":"+process.getgid(),...Object.keys(env).filter(k=>k.startsWith("AWS_")).flatMap(k=>["-e",k]),"-e","HOME=/tmp",...(fileOperation?["--mount","type=bind,source="+path+",target=/custody.age"+(mode==="write"?",readonly":"")]:[]),id,...command],env);
   const meta=JSON.parse(out);need(meta&&typeof meta==="object"&&!Array.isArray(meta));
   await check();
   if(operation==="get-object"){
    const st=await lstat(path);need(st.isFile()&&!st.isSymbolicLink()&&st.nlink===1&&st.uid===process.getuid()&&st.size>0&&st.size<=262144);
    need(meta.ContentLength===st.size&&meta.ContentRange==="bytes 0-"+(st.size-1)+"/"+st.size&&meta.VersionId===args.versionId);
    const ciphertext=await readFile(path);need(ciphertext.length===st.size);
    return {metadata:meta,ciphertext};
   }
   return meta;
  }catch{throw Error("HOLD_JOURNAL_AWS_CLI")}
  finally{
   // A perda da resposta Docker não permite retentar PUT. Limpar unicamente
   // o nome aleatório desta tentativa; falha de cleanup permanece HOLD.
   try{
    if(name){
     const list=JSON.parse("["+docker(["container","ls","-a","--filter","name=^/"+name+"$","--format","{{json .ID}}"]).trim().split("\n").filter(Boolean).join(",")+"]");
     need(list.length<=1);
     if(list.length){
      const found=JSON.parse(docker(["container","inspect",name]));
      need(found.length===1&&found[0].Name==="/"+name&&found[0].Config?.Labels?.["io.peos.permanent-e2e"]===x.runId+"-"+x.attempt);
      docker(["container","rm","-f",name]);
     }
    }
   }catch{throw Error("HOLD_JOURNAL_AWS_CLI_CLEANUP")}
   finally{if(dir)try{await rm(dir,{recursive:true,force:true})}catch{throw Error("HOLD_JOURNAL_AWS_CLI_CLEANUP")}}
  }
 };
 return Object.freeze({readScope,...(mode==="write"?{putObject:(args,bytes)=>run("put-object",args,bytes)}:{getObject:args=>run("get-object",args),getRetention:args=>run("get-object-retention",args)})});
}
