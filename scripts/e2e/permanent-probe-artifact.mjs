// Recuperação de evidência, sem escrita em provedor ou autorização operacional.
import {createHash} from "node:crypto";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {scope} from "./permanent-probe-admission.mjs";
import {readProbeReceiptMetadata,verifyRecoveredProbeReceipt} from "./permanent-probe-receipt.mjs";

const MAX=65536;
const need=(ok)=>{if(!ok)throw Error("ARTIFACT_REJECTED")};
const hash=b=>"sha256:"+createHash("sha256").update(b).digest("hex");
const extractor=fileURLToPath(new URL("../validation/peos-permanent-receipt-zip.py",import.meta.url));

// A URL temporária é obtida exclusivamente da API GitHub autenticada.
// Aceitar somente armazenamento Azure Blob HTTPS em host permitido. Se o
// provedor mudar a origem, HOLD até revisão; nunca seguir redirect arbitrário.
export function storageUrl(location){
 need(typeof location==="string"&&location.length<=8192&&!/[\u0000-\u0020\u007f\\]/.test(location));
 const u=new URL(location);
 need(u.protocol==="https:"&&!u.username&&!u.password&&!u.port&&!u.hash&&/^[a-z0-9]{3,24}\.blob\.core\.windows\.net$/.test(u.hostname));
 need(u.pathname.length>1&&u.searchParams.getAll("sig").length===1&&Boolean(u.searchParams.get("sig")));
 return u.href;
}
async function boundedArchive(r,expected){
 need(r?.status===200&&!r.redirected&&r.body&&Number.isSafeInteger(expected)&&expected>0&&expected<=MAX);
 need(/^(application\/(?:zip|octet-stream|x-zip-compressed))(?:\s*;|$)/i.test(r.headers.get("content-type")??""));
 const length=r.headers.get("content-length");
 need(length===null||(/^[0-9]+$/.test(length)&&Number(length)===expected));
 const reader=r.body.getReader(),chunks=[];let size=0;
 try{
  while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;need(size<=expected&&size<=MAX);chunks.push(value)}
 }finally{try{await reader.cancel()}catch{}reader.releaseLock()}
 need(size===expected);return Buffer.concat(chunks);
}
export function extractReceipt(archive){
 try{
  need(Buffer.isBuffer(archive)&&archive.length>0&&archive.length<=MAX);
  const child=spawnSync("/usr/bin/python3",["-I","-B",extractor],{input:archive,timeout:5000,maxBuffer:8192,stdio:["pipe","pipe","ignore"],env:{PATH:"/usr/bin:/bin",HOME:"/nonexistent",LANG:"C"}});
  need(!child.error&&child.status===0&&child.signal===null&&Buffer.isBuffer(child.stdout)&&child.stdout.length>0&&child.stdout.length<=4096);
  return child.stdout;
 }catch{throw Error("HOLD_PROBE_RECEIPT_ZIP")}
}
async function download(token,metadata,fetcher){
 need(Number.isSafeInteger(metadata.artifactId)&&metadata.artifactId>0&&/^sha256:[a-f0-9]{64}$/.test(metadata.archiveDigest));
 const first=await fetcher("https://api.github.com/repos/"+scope.repository+"/actions/artifacts/"+metadata.artifactId+"/zip",{method:"GET",headers:{Authorization:"Bearer "+token,Accept:"application/vnd.github+json","Cache-Control":"no-cache"},redirect:"manual",cache:"no-store",signal:AbortSignal.timeout(15000)});
 need(first?.status===302&&!first.redirected);
 const url=storageUrl(first.headers.get("location"));
 // Nunca enviar Authorization, cookies ou URL temporária para logs.
 const r=await fetcher(url,{method:"GET",headers:{Accept:"application/zip, application/octet-stream"},redirect:"error",credentials:"omit",cache:"no-store",signal:AbortSignal.timeout(15000)});
 const archive=await boundedArchive(r,metadata.archiveSize);
 need(hash(archive)===metadata.archiveDigest);
 return extractReceipt(archive);
}
export async function recoverProbeReceipt(token,x,{fetcher=fetch,clock=Date.now}={}){
 try{
  const before=await readProbeReceiptMetadata(token,x,{fetcher,clock});
  const bytes=await download(token,before,fetcher);
  const after=await readProbeReceiptMetadata(token,x,{fetcher,clock});
  need(JSON.stringify(before)===JSON.stringify(after));
  const result=verifyRecoveredProbeReceipt(bytes,after,x,clock());
  return Object.freeze({result:"PASS_PROBE_RECEIPT_ARTIFACT_RECOVERY_ONLY",operationalAdmission:"NOT_ATTESTED",artifactId:result.artifactId});
 }catch{throw Error("HOLD_PROBE_RECEIPT_ARTIFACT")}
}
