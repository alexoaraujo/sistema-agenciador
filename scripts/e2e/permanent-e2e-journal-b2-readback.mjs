// Transporte autenticado somente de metadados B2. Sem upload, download
// de objetos, alteração de retenção, CLI ou provisionamento de credenciais.
import {createHash} from "node:crypto";
import {journalB2Scope as s,verifyJournalB2KeyScope} from "./permanent-e2e-journal-b2.mjs";
const AUTH="https://api.backblazeb2.com/b2api/v4/b2_authorize_account";
const need=v=>{if(!v)throw Error("REJECTED")};
const token=v=>typeof v==="string"&&v.length>0&&v.length<=8192&&/^[\x21-\x7e]+$/.test(v);
const key=v=>token(v)&&!v.includes(":");
const hash=v=>createHash("sha256").update(v).digest("hex");
async function json(fetcher,url,authorization,body){
 const r=await fetcher(url,{method:body===undefined?"GET":"POST",headers:{Authorization:authorization,Accept:"application/json",...(body===undefined?{}:{"Content-Type":"application/json"})},...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:"error",credentials:"omit",cache:"no-store",signal:AbortSignal.timeout(15000)});
 need(r?.status===200&&!r.redirected&&r.body&&/^application\/json(?:\s*;|$)/i.test(r.headers.get("content-type")??""));
 const stream=r.body.getReader(),chunks=[];let size=0;
 try{while(true){const {done,value}=await stream.read();if(done)break;size+=value.byteLength;need(size<=1048576);chunks.push(value)}}finally{try{await stream.cancel()}catch{}stream.releaseLock()}
 const v=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(chunks)));
 need(v&&typeof v==="object"&&!Array.isArray(v));return v;
}
export async function readJournalB2Scope(mode,{keyId,applicationKey}={}, {fetcher=fetch}={}){
 try{
  need((mode==="write"||mode==="read")&&key(keyId)&&key(applicationKey)&&typeof fetcher==="function");
  const a=await json(fetcher,AUTH,"Basic "+Buffer.from(keyId+":"+applicationKey).toString("base64"));
  const api=a.apiInfo?.storageApi;
  need(token(a.authorizationToken)&&typeof a.accountId==="string"&&/^[a-fA-F0-9]{1,64}$/.test(a.accountId)&&typeof api?.apiUrl==="string"&&/^https:\/\/api[0-9]+\.backblazeb2\.com$/.test(api.apiUrl));
  // Validar o escopo concedido antes de enviar o token a outro host B2.
  const provisional={bucketId:s.bucketId,bucketName:s.bucket,bucketType:"allPrivate",fileLockConfiguration:{isClientAuthorizedToRead:true,value:{isFileLockEnabled:true}}};
  verifyJournalB2KeyScope(mode,api,provisional);
  const response=await json(fetcher,api.apiUrl+"/b2api/v4/b2_list_buckets",a.authorizationToken,{accountId:a.accountId,bucketId:s.bucketId});
  need(Array.isArray(response.buckets)&&response.buckets.length===1);
  verifyJournalB2KeyScope(mode,api,response.buckets[0]);
  return Object.freeze({result:"PASS_JOURNAL_B2_AUTHENTICATED_SCOPE_ONLY",mode,keyIdSha256:hash(keyId),operationalAdmission:"NOT_ATTESTED",liveExecutionAuthorized:false});
 }catch{throw Error("HOLD_JOURNAL_B2_AUTHENTICATED_SCOPE")}
}
