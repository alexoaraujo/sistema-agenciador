import {test} from "node:test";
import assert from "node:assert/strict";
import {createJournalB2ReadOnlyAdapter} from "../scripts/e2e/permanent-e2e-journal-b2-s3-readonly.mjs";
import {journalB2Scope as s} from "../scripts/e2e/permanent-e2e-journal-b2.mjs";
const keyId="read-key-id",applicationKey="read-application-key",versionId="version-abc";
const objectKey=s.prefix+"a".repeat(40)+"/"+"b".repeat(40)+"/dpl_synthetic/12-1/01-"+"c".repeat(64)+".age";
const ciphertext=Buffer.concat([Buffer.from("age-encryption.org/v1\n"),Buffer.alloc(64,7)]);
const now=Date.parse("2026-12-10T03:00:00Z"),clock=()=>now;
const scopeApi={authorizationToken:"b2-read-token",accountId:"a1b2c3",apiInfo:{storageApi:{apiUrl:"https://api999.backblazeb2.com",s3ApiUrl:s.endpoint,allowed:{buckets:[{id:s.bucketId,name:s.bucket}],namePrefix:s.prefix,capabilities:["listBuckets","readBucketRetentions","readFiles","readFileRetentions"]}}}};
const bucket={bucketId:s.bucketId,bucketName:s.bucket,bucketType:"allPrivate",fileLockConfiguration:{isClientAuthorizedToRead:true,value:{isFileLockEnabled:true}}};
function fixture({badVersion=false,redirect=false,badRetention=false}={}){
 const calls=[];
 const fetcher=async(url,options)=>{
  calls.push({url,options});
  if(url==="https://api.backblazeb2.com/b2api/v4/b2_authorize_account")return new Response(JSON.stringify(scopeApi),{headers:{"content-type":"application/json"}});
  if(url==="https://api999.backblazeb2.com/b2api/v4/b2_list_buckets")return new Response(JSON.stringify({buckets:[bucket]}),{headers:{"content-type":"application/json"}});
  if(redirect)return new Response(null,{status:302,headers:{location:"https://evil.invalid"}});
  if(url.includes("?retention=")){
   const xml=badRetention?"<Retention><Mode>GOVERNANCE</Mode><RetainUntilDate>2027-01-10T03:00:00.538Z</RetainUntilDate></Retention>":"<GetObjectRetentionOutput><Retention><Mode>COMPLIANCE</Mode><RetainUntilDate>2027-01-10T03:00:00Z</RetainUntilDate></Retention></GetObjectRetentionOutput>";
   return new Response(xml,{headers:{"content-type":"application/xml"}});
  }
  return new Response(ciphertext,{headers:{"content-length":String(ciphertext.length),"x-amz-version-id":badVersion?"other":versionId}});
 };
 return {adapter:createJournalB2ReadOnlyAdapter({keyId,applicationKey,fetcher,clock}),calls};
}
test("B2 read-only adapter verifies scoped key, signed exact-version GET and Object Lock retention",async()=>{
 const f=fixture(),scope=await f.adapter.readScope("read");
 assert.equal(scope.result,"PASS_JOURNAL_B2_AUTHENTICATED_SCOPE_ONLY");assert.equal(scope.mode,"read");
 const object=await f.adapter.getObject({bucket:s.bucket,key:objectKey,versionId});
 assert.deepEqual(object.ciphertext,ciphertext);assert.equal(object.metadata.VersionId,versionId);
 const retention=await f.adapter.getRetention({bucket:s.bucket,key:objectKey,versionId});
 assert.equal(retention.Retention.Mode,"COMPLIANCE");assert.equal(retention.Retention.RetainUntilDate,"2027-01-10T03:00:00Z");
 const s3=f.calls.filter(x=>x.url.startsWith(s.endpoint));
 assert.equal(s3.length,2);assert.ok(s3.every(x=>x.options.method==="GET"&&x.options.redirect==="error"&&x.options.credentials==="omit"&&x.options.headers.Authorization.startsWith("AWS4-HMAC-SHA256 Credential="+keyId+"/")));
 assert.ok(s3.every(x=>x.url.includes("versionId="+versionId)));
 assert.ok(s3.every(x=>x.options.headers["x-amz-date"]==="20261210T030000Z"&&x.options.headers["x-amz-content-sha256"]=== "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"&&/Signature=[a-f0-9]{64}$/.test(x.options.headers.Authorization)));
});
test("B2 adapter rejects wrong version, retention mode, redirects and invalid key scope",async()=>{
 const v=fixture({badVersion:true});await assert.rejects(v.adapter.getObject({bucket:s.bucket,key:objectKey,versionId}));
 const r=fixture({badRetention:true});await assert.rejects(r.adapter.getRetention({bucket:s.bucket,key:objectKey,versionId}));
 const d=fixture({redirect:true});await assert.rejects(d.adapter.getObject({bucket:s.bucket,key:objectKey,versionId}));
 await assert.rejects(v.adapter.getObject({bucket:"other",key:objectKey,versionId}));
 await assert.rejects(v.adapter.getObject({bucket:s.bucket,key:"../outside",versionId}));
 await assert.rejects(v.adapter.readScope("write"));
});
test("adapter rejects write credentials and unknown options",()=>{
 assert.throws(()=>createJournalB2ReadOnlyAdapter({keyId,applicationKey,writeKey:"never"}),/HOLD_JOURNAL_B2_READ_ONLY_ADAPTER_CONFIG/);
 assert.throws(()=>createJournalB2ReadOnlyAdapter({keyId,applicationKey,mode:"write"}),/HOLD_JOURNAL_B2_READ_ONLY_ADAPTER_CONFIG/);
});
