import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {journalB2Scope as s,journalObjectKey} from "../scripts/e2e/permanent-e2e-journal-b2.mjs";
import {journalAwsArguments,auditedAwsImage} from "../scripts/e2e/permanent-e2e-journal-aws-cli.mjs";
const x={controller:"a".repeat(40),candidate:"b".repeat(40),deployment:"dpl_synthetic",runId:12,attempt:1},seq=3,manifest="c".repeat(64);
const key=journalObjectKey(x,seq,manifest),now=Date.parse("2026-12-09T18:20:00Z");
const bytes=Buffer.concat([Buffer.from("age-encryption.org/v1\n"),Buffer.alloc(64,7)]);
const put={bucket:s.bucket,key,contentMD5:createHash("md5").update(bytes).digest("base64"),objectLockMode:"COMPLIANCE",objectLockRetainUntilDate:"2027-01-08T18:21:00Z"};
const get={bucket:s.bucket,key,versionId:"synthetic-version"};
test("AWS CLI escopo fixo, upload com MD5 e retenção Compliance",()=>{
 const r=journalAwsArguments("write","put-object",x,seq,manifest,put,bytes,now);
 assert.deepEqual(r,["--no-cli-pager","--endpoint-url",s.endpoint,"--region",s.region,"--output","json","s3api","put-object","--bucket",s.bucket,"--key",key,"--body","/custody.age","--content-md5",put.contentMD5,"--object-lock-mode","COMPLIANCE","--object-lock-retain-until-date",put.objectLockRetainUntilDate]);
 for(const patch of [{key:key+"x"},{bucket:"other"},{objectLockMode:"GOVERNANCE"},{contentMD5:"bad"},{objectLockRetainUntilDate:"2026-12-10T18:20:00Z"},{objectLockRetainUntilDate:"2028-01-08T18:21:00Z"},{extra:"--bypass-governance-retention"}])assert.throws(()=>journalAwsArguments("write","put-object",x,seq,manifest,{...put,...patch},bytes,now));
 assert.throws(()=>journalAwsArguments("write","put-object",x,seq,manifest,put,Buffer.alloc(64),now));
});
test("AWS CLI readback somente versão explícita e faixa limitada",()=>{
 const r=journalAwsArguments("read","get-object",x,seq,manifest,get,undefined,now);
 assert.deepEqual(r.slice(-5),["--version-id",get.versionId,"--range","bytes=0-262143","/custody.age"]);
 assert.deepEqual(journalAwsArguments("read","get-object-retention",x,seq,manifest,get,undefined,now).slice(-2),["--version-id",get.versionId]);
 for(const versionId of ["","null","--region","bad\nversion"]){
  assert.throws(()=>journalAwsArguments("read","get-object",x,seq,manifest,{...get,versionId},undefined,now));
 }
 for(const [mode,op,args,input] of [["read","put-object",put,bytes],["write","get-object",get,undefined],["read","delete-object",get,undefined],["write","put-object-retention",put,bytes],["read","get-object",get,bytes]])assert.throws(()=>journalAwsArguments(mode,op,x,seq,manifest,args,input,now));
});

test("journal requires the sealed AWS image and independent configured ID to agree",()=>{
 const id="sha256:"+"a".repeat(64);
 assert.equal(auditedAwsImage({AGENCY_AWS_IMAGE_ID:id},id),id);
 for(const value of [undefined,"latest","sha256:"+"b".repeat(64),id+"\n"]){
  assert.throws(()=>auditedAwsImage({AGENCY_AWS_IMAGE_ID:value},id));
 }
 assert.throws(()=>auditedAwsImage({AGENCY_AWS_IMAGE_ID:"latest"},"latest"));
});
