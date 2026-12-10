// Executor local age. Nenhuma rede, publicação, CLI ou autorização operacional.
// O SHA esperado deve vir de manifesto de toolchain validado independentemente.
import {createHash} from "node:crypto";
import {open,lstat,realpath} from "node:fs/promises";
import {constants} from "node:fs";
import {isAbsolute,resolve,join} from "node:path";
import {spawnSync} from "node:child_process";
const need=v=>{if(!v)throw Error("REJECTED")};
const digest=v=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
const recipient=v=>typeof v==="string"&&/^age1[023456789acdefghjklmnpqrstuvwxyz]{58}$/.test(v);
const childEnv=Object.freeze({PATH:"/usr/bin:/bin",HOME:"/nonexistent",LANG:"C",LC_ALL:"C"});
async function privateDirectory(path){
 need(typeof path==="string"&&isAbsolute(path)&&resolve(path)===path&&await realpath(path)===path);
 const st=await lstat(path);need(st.isDirectory()&&!st.isSymbolicLink()&&st.uid===process.getuid()&&(st.mode&0o7777)===0o700);
}
async function verifyBinary(directory,expected){
 await privateDirectory(directory);need(digest(expected));
 const path=join(directory,"age");
 const fd=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 try{
  const a=await fd.stat({bigint:true});
  need(a.isFile()&&a.nlink===1n&&a.uid===BigInt(process.getuid())&&(a.mode&0o7022n)===0n&&(a.mode&0o100n)!==0n&&a.size>0n&&a.size<=134217728n);
  const h=createHash("sha256");let size=0n;
  for await(const bytes of fd.createReadStream({autoClose:false})){size+=BigInt(bytes.length);need(size<=a.size);h.update(bytes)}
  const b=await fd.stat({bigint:true}),n=await lstat(path,{bigint:true});
  need(size===a.size&&h.digest("hex")===expected&&["dev","ino","size","mode","uid","nlink","mtimeNs","ctimeNs"].every(k=>a[k]===b[k]&&a[k]===n[k]));
  return path;
 }finally{await fd.close()}
}
async function identityPath(directory){
 await privateDirectory(directory);
 const path=join(directory,"identity.txt"),st=await lstat(path);
 need(st.isFile()&&!st.isSymbolicLink()&&st.nlink===1&&st.uid===process.getuid()&&(st.mode&0o7777)===0o600&&st.size>0&&st.size<=4096&&await realpath(path)===path);
 return path;
}
async function invoke(directory,expected,args,input,maxBuffer){
 const path=await verifyBinary(directory,expected);
 const child=spawnSync(path,args,{input,env:childEnv,shell:false,windowsHide:true,timeout:15000,maxBuffer,stdio:["pipe","pipe","ignore"]});
 need(!child.error&&child.status===0&&child.signal===null&&Buffer.isBuffer(child.stdout)&&child.stdout.length>0&&child.stdout.length<=maxBuffer);
 await verifyBinary(directory,expected);
 return child.stdout;
}
// O diretório precisa ser exclusivo do executor confiável. Readback do
// binário antes/depois não é sandbox contra outro processo com o mesmo UID.
export function createLocalAgeEncryptor(directory,expected){
 return async (plain,to)=>{
  try{
   need(Buffer.isBuffer(plain)&&plain.length>0&&plain.length<=140000&&recipient(to));
   return await invoke(directory,expected,["--encrypt","--recipient",to],plain,262144);
  }catch{throw Error("HOLD_LOCAL_AGE_ENCRYPT")}
 };
}
export function createLocalAgeDecryptor(directory,expected,identityDirectory){
 return async ciphertext=>{
  try{
   need(Buffer.isBuffer(ciphertext)&&ciphertext.length>0&&ciphertext.length<=262144);
   const path=await identityPath(identityDirectory);
   return await invoke(directory,expected,["--decrypt","--identity",path],ciphertext,140000);
  }catch{throw Error("HOLD_LOCAL_AGE_DECRYPT")}
 };
}
