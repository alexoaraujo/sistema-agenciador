// Read-only Backblaze B2 S3 adapter. Exact-version GET and Object Lock
// retention only; no upload, delete, retention mutation, or write credentials.
import {createHmac,createHash} from "node:crypto";
import {journalB2Scope as s} from "./permanent-e2e-journal-b2.mjs";
import {readJournalB2Scope} from "./permanent-e2e-journal-b2-readback.mjs";
const need=v=>{if(!v)throw Error("REJECTED")};
const emptyHash=createHash("sha256").update(Buffer.alloc(0)).digest("hex");
const version=v=>typeof v==="string"&&v.length>0&&v.length<=1024&&v!=="null"&&!v.startsWith("-")&&/^[A-Za-z0-9._~+=/-]+$/.test(v);
const key=v=>typeof v==="string"&&v.length<=1024&&new RegExp("^"+s.prefix+"[a-f0-9]{40}/[a-f0-9]{40}/dpl_[A-Za-z0-9]+/[1-9][0-9]*-[1-9][0-9]*/[0-9]{2}-[a-f0-9]{64}\.age$").test(v);
const hmac=(key,value,encoding)=>createHmac("sha256",key).update(value).digest(encoding);
const uriPart=v=>encodeURIComponent(v).replace(/[!'()*]/g,c=>"%"+c.charCodeAt(0).toString(16).toUpperCase());
const encodePath=v=>v.split("/").map(uriPart).join("/");
function signedRequest(method,objectKey,versionId,retention,credentials,clock){
 const now=clock();need(Number.isFinite(now));
 const d=new Date(now),amz=d.toISOString().replace(/[:-]|\.\d{3}/g,""),day=amz.slice(0,8);
 const host=new URL(s.endpoint).host,region=s.region,service="s3",scope=day+"/"+region+"/"+service+"/aws4_request";
 const path="/"+encodePath(s.bucket)+"/"+encodePath(objectKey);
 const params=retention?[["retention",""],["versionId",versionId]]:[["versionId",versionId]];
 const query=params.map(([k,v])=>uriPart(k)+"="+uriPart(v)).sort().join("&");
 const headers="host:"+host+"\n"+"x-amz-content-sha256:"+emptyHash+"\n"+"x-amz-date:"+amz+"\n";
 const signedHeaders="host;x-amz-content-sha256;x-amz-date";
 const canonical=[method,path,query,headers,signedHeaders,emptyHash].join("\n");
 const toSign="AWS4-HMAC-SHA256\n"+amz+"\n"+scope+"\n"+createHash("sha256").update(canonical).digest("hex");
 const kDate=hmac("AWS4"+credentials.applicationKey,day),kRegion=hmac(kDate,region),kService=hmac(kRegion,service),kSigning=hmac(kService,"aws4_request");
 const signature=hmac(kSigning,toSign,"hex");
 return {url:s.endpoint+path+"?"+query,headers:{Authorization:"AWS4-HMAC-SHA256 Credential="+credentials.keyId+"/"+scope+", SignedHeaders="+signedHeaders+", Signature="+signature,"x-amz-date":amz,"x-amz-content-sha256":emptyHash,Accept:retention?"application/xml":"application/octet-stream"}};
}
async function readBytes(response,max){
 need(response&&response.status===200&&!response.redirected&&(!response.url||response.url.startsWith(s.endpoint+"/"))&&response.body);
 const reader=response.body.getReader(),chunks=[];let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;need(size<=max);chunks.push(value)}}finally{try{await reader.cancel()}catch{}reader.releaseLock()}
 return Buffer.concat(chunks);
}
function parseRetention(xml){
 need(typeof xml==="string"&&xml.length<=8192&&!/<!DOCTYPE|<!ENTITY/i.test(xml));
 const mode=xml.match(/<Mode>([^<]+)<\/Mode>/g),dates=xml.match(/<RetainUntilDate>([^<]+)<\/RetainUntilDate>/g);
 need(mode?.length===1&&dates?.length===1);
 const m=mode[0].match(/^<Mode>(COMPLIANCE)<\/Mode>$/),d=dates[0].match(/^<RetainUntilDate>([0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]{1,3})?Z)<\/RetainUntilDate>$/);
 const t=d?Date.parse(d[1]):NaN,fraction=d?.[1].match(/\.(\d{1,3})Z$/)?.[1]??"";
 const normalized=d?.[1].replace(/(?:\.\d{1,3})?Z$/, "."+fraction.padEnd(3,"0")+"Z");
 need(m&&d&&Number.isFinite(t)&&new Date(t).toISOString()===normalized);
 return Object.freeze({Retention:Object.freeze({Mode:m[1],RetainUntilDate:d[1]})});
}
export function createJournalB2ReadOnlyAdapter(options={}){
 try{
  need(options&&typeof options==="object"&&!Array.isArray(options)&&Object.keys(options).every(k=>["keyId","applicationKey","fetcher","clock"].includes(k)));
  const {keyId,applicationKey,fetcher=fetch,clock=Date.now}=options;
  need(typeof keyId==="string"&&/^[\x21-\x7e]{1,128}$/.test(keyId)&&!keyId.includes(":")&&typeof applicationKey==="string"&&/^[\x21-\x7e]{1,256}$/.test(applicationKey)&&!applicationKey.includes(":")&&typeof fetcher==="function"&&typeof clock==="function");
  const credentials=Object.freeze({keyId,applicationKey});
  const checkArgs=args=>need(args&&Object.keys(args).sort().join(",")==="bucket,key,versionId"&&args.bucket===s.bucket&&key(args.key)&&version(args.versionId));
  const readScope=async mode=>{need(mode==="read");return readJournalB2Scope("read",credentials,{fetcher})};
  const getObject=async args=>{
   try{
    checkArgs(args);const signed=signedRequest("GET",args.key,args.versionId,false,credentials,clock);
    const response=await fetcher(signed.url,{method:"GET",headers:signed.headers,redirect:"error",credentials:"omit",cache:"no-store",signal:AbortSignal.timeout(15000)});
    need(response.status===200&&response.headers.get("x-amz-version-id")===args.versionId);
    const contentLength=Number(response.headers.get("content-length")),ciphertext=await readBytes(response,262144);
    need(Number.isSafeInteger(contentLength)&&contentLength===ciphertext.length&&ciphertext.length>32);
    return Object.freeze({ciphertext,metadata:Object.freeze({VersionId:args.versionId,ContentLength:contentLength})});
   }catch{throw Error("HOLD_JOURNAL_B2_S3_GET_OBJECT")}
  };
  const getRetention=async args=>{
   try{
    checkArgs(args);const signed=signedRequest("GET",args.key,args.versionId,true,credentials,clock);
    const response=await fetcher(signed.url,{method:"GET",headers:signed.headers,redirect:"error",credentials:"omit",cache:"no-store",signal:AbortSignal.timeout(15000)});
    need(response.status===200&&/^application\/xml(?:\s*;|$)/i.test(response.headers.get("content-type")??""));
    const bytes=await readBytes(response,8192);
    return parseRetention(new TextDecoder("utf-8",{fatal:true}).decode(bytes));
   }catch{throw Error("HOLD_JOURNAL_B2_S3_GET_RETENTION")}
  };
  return Object.freeze({readScope,getObject,getRetention});
 }catch{throw Error("HOLD_JOURNAL_B2_READ_ONLY_ADAPTER_CONFIG")}
}
