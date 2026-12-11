import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {journalB2Scope as s} from "../scripts/e2e/permanent-e2e-journal-b2.mjs";
import {readJournalB2Scope} from "../scripts/e2e/permanent-e2e-journal-b2-readback.mjs";
const credentials={keyId:"synthetic-id",applicationKey:"synthetic-key"};
function fixture(mode,change={}){
 const calls=[],token="synthetic-b2-token",apiUrl="https://api005.backblazeb2.com",accountId="a".repeat(12);
 const auth={authorizationToken:token,accountId,apiInfo:{storageApi:{apiUrl,s3ApiUrl:s.endpoint,allowed:{buckets:[{id:s.bucketId,name:s.bucket}],namePrefix:s.prefix,capabilities:["listBuckets","readBucketRetentions",...(mode==="read"?["readFiles","readFileRetentions"]:["writeFiles","writeFileRetentions"])]}}}};
 const bucket={bucketId:s.bucketId,bucketName:s.bucket,bucketType:"allPrivate",fileLockConfiguration:{isClientAuthorizedToRead:true,value:{isFileLockEnabled:true}}};
 const response=v=>new Response(JSON.stringify(v),{status:200,headers:{"Content-Type":"application/json"}});
 const fetcher=async(url,options)=>{
  calls.push([url,options.method]);
  assert.equal(options.redirect,"error");assert.equal(options.credentials,"omit");assert.equal(options.cache,"no-store");
  if(calls.length===1){
   assert.equal(url,"https://api.backblazeb2.com/b2api/v4/b2_authorize_account");
   assert.equal(options.method,"GET");assert.equal(options.headers.Authorization,"Basic "+Buffer.from("synthetic-id:synthetic-key").toString("base64"));
   if(change.auth)change.auth(auth);
   return response(auth);
  }
  assert.equal(url,apiUrl+"/b2api/v4/b2_list_buckets");assert.equal(options.method,"POST");assert.equal(options.headers.Authorization,token);
  assert.deepEqual(JSON.parse(options.body),{accountId,bucketId:s.bucketId});
  if(change.bucket)change.bucket(bucket);
  return response({buckets:[bucket]});
 };
 return {calls,fetcher};
}
for(const mode of ["write","read"])test("B2 metadata autenticado "+mode+" com tokens separados e sem mutação",async()=>{
 const f=fixture(mode),r=await readJournalB2Scope(mode,credentials,f);
 assert.deepEqual(r,{result:"PASS_JOURNAL_B2_AUTHENTICATED_SCOPE_ONLY",mode,keyIdSha256:createHash("sha256").update(credentials.keyId).digest("hex"),operationalAdmission:"NOT_ATTESTED",liveExecutionAuthorized:false});
 assert.equal(f.calls.length,2);
 assert.ok(!JSON.stringify(r).includes("synthetic"));
});
test("rejeita redirecionamento de token, prefixo e capacidade excessiva antes do segundo request",async()=>{
 for(const change of [a=>a.apiInfo.storageApi.apiUrl="https://evil.invalid",a=>a.apiInfo.storageApi.allowed.namePrefix="sistema-agenciador/backups/",a=>a.apiInfo.storageApi.allowed.capabilities.push("deleteFiles"),a=>a.apiInfo.storageApi.s3ApiUrl="https://evil.invalid",a=>a.authorizationToken="bad\nvalue"]){
  const f=fixture("read",{auth:change});
  await assert.rejects(readJournalB2Scope("read",credentials,f),/HOLD_JOURNAL_B2_AUTHENTICATED_SCOPE/);assert.equal(f.calls.length,1);
 }
});
test("bucket divergente, ausência de lock e falhas HTTP são HOLD",async()=>{
 for(const change of [b=>b.bucketType="allPublic",b=>b.fileLockConfiguration.value.isFileLockEnabled=false,b=>b.bucketId="other"]){
  const f=fixture("read",{bucket:change});await assert.rejects(readJournalB2Scope("read",credentials,f),/HOLD_JOURNAL_B2_AUTHENTICATED_SCOPE/);assert.equal(f.calls.length,2);
 }
 for(const r of [new Response(null,{status:302,headers:{Location:"https://evil.invalid"} }),new Response("x".repeat(1048577),{headers:{"content-type":"application/json"}}),new Response("{}",{status:403,headers:{"content-type":"application/json"}})]){
  await assert.rejects(readJournalB2Scope("read",credentials,{fetcher:async()=>r}),/HOLD_JOURNAL_B2_AUTHENTICATED_SCOPE/);
 }
});
