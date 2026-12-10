import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,chmod,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createHash,generateKeyPairSync,sign} from "node:crypto";
import {initializeCustodyLedger,openCustodyLedger} from "../scripts/e2e/permanent-e2e-custody-ledger.mjs";
import {createCustodyPublisherService} from "../scripts/e2e/permanent-e2e-custody-service.mjs";
import {createCustodyHttpTransport,custodyRequestAudience} from "../scripts/e2e/permanent-e2e-custody-http.mjs";
import {createSignedCustodyHeadClient,createSignedUploadReservationClient} from "../scripts/e2e/permanent-e2e-custody-head-protocol.mjs";
import {journalB2Scope,journalObjectKey} from "../scripts/e2e/permanent-e2e-journal-b2.mjs";
import {createJournalB2ReadOnlyAdapter} from "../scripts/e2e/permanent-e2e-journal-b2-s3-readonly.mjs";
import {e2eScope as s} from "../scripts/e2e/permanent-e2e-contract.mjs";
const now=Date.parse("2026-12-10T03:00:00Z"),clock=()=>now;
const hash=b=>createHash("sha256").update(b).digest("hex");
const canonical=v=>JSON.stringify(v,(_,o)=>o&&typeof o==="object"&&!Array.isArray(o)?Object.fromEntries(Object.keys(o).sort().map(k=>[k,o[k]])):o);
const iso=v=>new Date(v).toISOString().replace(".000Z","Z");
const binding={controller:"a".repeat(40),candidate:"b".repeat(40),deployment:"dpl_synthetic",runId:12,attempt:1};
const rsa=generateKeyPairSync("rsa",{modulusLength:2048}),ed=generateKeyPairSync("ed25519");
const jwk={...rsa.publicKey.export({format:"jwk"}),kid:"service-test",alg:"RS256",use:"sig"};
const b64=v=>Buffer.from(JSON.stringify(v)).toString("base64url");
const writerIdSha256=hash("writer-key-id"),readerIdSha256=hash("reader-key-id");
const ciphertext=Buffer.concat([Buffer.from("age-encryption.org/v1\n"),Buffer.alloc(64,7)]);
const writtenAt=iso(now),retainUntil=iso(now+31*86400000);
function token(aud){
 const seconds=now/1000,p={iss:"https://token.actions.githubusercontent.com",aud,sub:"repo:"+s.repository+":environment:"+s.environment,repository:s.repository,repository_id:"123",repository_owner_id:"456",environment:s.environment,event_name:"workflow_dispatch",ref:"refs/heads/main",ref_type:"branch",sha:binding.controller,workflow_ref:s.repository+"/"+s.workflow+"@refs/heads/main",workflow_sha:binding.controller,run_id:String(binding.runId),run_attempt:String(binding.attempt),runner_environment:"github-hosted",iat:seconds,nbf:seconds,exp:seconds+300,jti:"service-test"};
 const input=b64({alg:"RS256",kid:jwk.kid,typ:"JWT"})+"."+b64(p);
 return input+"."+sign("RSA-SHA256",Buffer.from(input),rsa.privateKey).toString("base64url");
}
async function fixture(t,{corruptReadback=false,wrongReaderKey=false}={}){
 const root=await mkdtemp(join(tmpdir(),"peos-custody-service-"));await chmod(root,0o700);initializeCustodyLedger(root);
 const ledger=openCustodyLedger(root);t.after(async()=>{ledger.close();await rm(root,{recursive:true,force:true})});
 const e2e=canonical({version:1,purpose:"permanent-preview-auth0-e2e",environment:s.environment,...Object.fromEntries(["repository","project","alias","neonProject","neonBranch","neonEndpoint","database"].map(k=>[k,s[k]])),...binding,probeDeployment:"dpl_probe",probeRunId:10,probeAttempt:1,probeReceiptSha256:"c".repeat(64),auth0ClientIdSha256:"d".repeat(64),issuedAt:iso(now-1800000),expiresAt:iso(now+1800000),revoked:false});
 const custody=canonical({version:1,purpose:"permanent-preview-journal-custody",repository:s.repository,environment:s.environment,...binding,origin:"https://custody.example.invalid",publicKeySha256:hash(ed.publicKey.export({format:"der",type:"spki"})),recipientSha256:hash("age1synthetic"),writerKeyIdSha256:writerIdSha256,readerKeyIdSha256:readerIdSha256,toolchainManifestSha256:"d".repeat(64),awsImageId:"sha256:"+"e".repeat(64),issuedAt:iso(now-1800000),expiresAt:iso(now+1800000),revoked:false});
 const environment={name:s.environment,can_admins_bypass:false,protection_rules:[{type:"required_reviewers",prevent_self_review:false,reviewers:[{type:"User",reviewer:{id:325264809}}]}],deployment_branch_policy:{custom_branch_policies:true,protected_branches:false}};
 const repository={id:123,full_name:s.repository,owner:{id:456}};
 const docs=new Map([
  ["/git/ref/heads/main",{ref:"refs/heads/main",object:{sha:binding.controller}}],
  ["/git/ref/heads/preview",{ref:"refs/heads/preview",object:{sha:binding.candidate}}],
  ["/environments/"+s.environment,environment],
  ["/environments/"+s.environment+"/deployment-branch-policies?per_page=100",{total_count:1,branch_policies:[{name:"main",type:"branch"}]}],
  ["/actions/runs/"+binding.runId,{id:binding.runId,run_attempt:binding.attempt,event:"workflow_dispatch",status:"in_progress",head_branch:"main",head_sha:binding.controller,path:s.workflow,repository,head_repository:repository}],
  ["/environments/"+s.environment+"/variables/PEOS_PERMANENT_E2E_AUTHORIZATION",{name:"PEOS_PERMANENT_E2E_AUTHORIZATION",value:e2e}],
  ["/environments/"+s.environment+"/variables/PEOS_PERMANENT_E2E_CUSTODY_AUTHORIZATION",{name:"PEOS_PERMANENT_E2E_CUSTODY_AUTHORIZATION",value:custody}]
 ]);
 const githubFetcher=async(url,o)=>{
  assert.equal(o.method,"GET");assert.equal(o.redirect,"error");assert.equal(o.headers.Authorization,"Bearer synthetic-github-read");
  const prefix="https://api.github.com/repos/"+s.repository;assert.ok(url.startsWith(prefix+"/"));
  const value=docs.get(url.slice(prefix.length));
  return new Response(value?JSON.stringify(value):null,{status:value?200:404,headers:{"content-type":"application/json"}});
 };
 const oidcFetcher=async(url,o)=>{
  assert.equal(url,"https://token.actions.githubusercontent.com/.well-known/jwks");assert.equal(o.redirect,"error");
  return new Response(JSON.stringify({keys:[jwk]}),{headers:{"content-type":"application/json"}});
 };
 const b2Fetcher=async(url,o)=>{
  if(url==="https://api.backblazeb2.com/b2api/v4/b2_authorize_account")return new Response(JSON.stringify({authorizationToken:"b2-read-token",accountId:"a1b2c3",apiInfo:{storageApi:{apiUrl:"https://api999.backblazeb2.com",s3ApiUrl:journalB2Scope.endpoint,allowed:{buckets:[{id:journalB2Scope.bucketId,name:journalB2Scope.bucket}],namePrefix:journalB2Scope.prefix,capabilities:["listBuckets","readBucketRetentions","readFiles","readFileRetentions"]}}}}),{headers:{"content-type":"application/json"}});
  if(url==="https://api999.backblazeb2.com/b2api/v4/b2_list_buckets")return new Response(JSON.stringify({buckets:[{bucketId:journalB2Scope.bucketId,bucketName:journalB2Scope.bucket,bucketType:"allPrivate",fileLockConfiguration:{isClientAuthorizedToRead:true,value:{isFileLockEnabled:true}}}]}),{headers:{"content-type":"application/json"}});
  if(url.startsWith(journalB2Scope.endpoint)){
   assert.equal(o.method,"GET");assert.equal(o.redirect,"error");assert.equal(o.credentials,"omit");
   if(url.includes("?retention="))return new Response("<GetObjectRetentionOutput><Retention><Mode>COMPLIANCE</Mode><RetainUntilDate>"+retainUntil.replace("Z",".538Z")+"</RetainUntilDate></Retention></GetObjectRetentionOutput>",{headers:{"content-type":"application/xml"}});
   assert.ok(url.includes("versionId=version-1"));
   return new Response(corruptReadback?Buffer.alloc(ciphertext.length,1):ciphertext,{headers:{"content-length":String(ciphertext.length),"x-amz-version-id":"version-1"}});
  }
  throw Error("UNEXPECTED_B2_REQUEST");
 };
 const b2Reader=createJournalB2ReadOnlyAdapter({keyId:wrongReaderKey?"other-reader-key":"reader-key-id",applicationKey:"reader-application-key",fetcher:b2Fetcher,clock});
 const service=createCustodyPublisherService({
  origin:"https://custody.example.invalid",expectedOriginSha256:hash("https://custody.example.invalid"),
  repositoryId:"123",ownerId:"456",subject:"repo:"+s.repository+":environment:"+s.environment,
  githubReadToken:"synthetic-github-read",expectedE2E:e2e,expectedCustody:custody,
  publicKey:ed.publicKey,privateKey:ed.privateKey,ledger,githubFetcher,oidcFetcher,clock,
  ...b2Reader
 });
 const transport=createCustodyHttpTransport({origin:"https://custody.example.invalid",expectedOriginSha256:hash("https://custody.example.invalid"),clock,getIdentityToken:async aud=>token(aud),fetcher:async(url,o)=>service(new Request(url,o))});
 const keyOptions={publicKey:ed.publicKey,expectedPublicKeySha256:hash(ed.publicKey.export({format:"der",type:"spki"})),clock};
 const client=createSignedCustodyHeadClient(binding,{...keyOptions,transport});
 const reservationClient=createSignedUploadReservationClient(binding,{...keyOptions,transport});
 const manifestSha256="f".repeat(64),key=journalObjectKey(binding,1,manifestSha256);
 const reservation={nextSeq:1,manifestSha256,key,ciphertextSha256:hash(ciphertext),ciphertextSize:ciphertext.length};
 const head={nextSeq:1,manifestSha256,reference:{key,versionId:"version-1",manifestSha256,ciphertextSha256:hash(ciphertext),ciphertextSize:ciphertext.length,writerIdSha256,writtenAt,retainUntil}};
 return {client,reservationClient,reservation,head,ledger};
}
test("composes OIDC, authorization, B2 exact-version readback, SQLite CAS and Ed25519 receipt",async t=>{
 const f=await fixture(t);assert.equal(await f.client.readHead(binding),null);
 const reserved=await f.reservationClient(null,f.reservation);assert.equal(reserved.result,"PASS_SIGNED_UPLOAD_RESERVATION_CONTRACT_ONLY");
 const committed=await f.client.commitHead(binding,null,f.head);assert.equal(committed.result,"PASS_CUSTODY_HEAD_CAS_CONTRACT_ONLY");
 assert.deepEqual(await f.client.readHead(binding),f.head);assert.deepEqual(f.ledger.read(binding),f.head);
});
test("B2 ciphertext mismatch fails closed and leaves the custody head unchanged",async t=>{
 const f=await fixture(t,{corruptReadback:true});assert.equal(await f.client.readHead(binding),null);
 await f.reservationClient(null,f.reservation);
 await assert.rejects(f.client.commitHead(binding,null,f.head),/HOLD_SIGNED_CUSTODY_HEAD/);
 assert.equal(f.ledger.read(binding),null);
});
test("read key identity must match the independent custody binding",async t=>{
 const f=await fixture(t,{wrongReaderKey:true});assert.equal(await f.client.readHead(binding),null);
 await f.reservationClient(null,f.reservation);
 await assert.rejects(f.client.commitHead(binding,null,f.head),/HOLD_SIGNED_CUSTODY_HEAD/);
 assert.equal(f.ledger.read(binding),null);
});
test("service rejects missing read-only B2 adapters and any writer credential",()=>{
 assert.throws(()=>createCustodyPublisherService({readScope:()=>{},getObject:()=>{}}),/HOLD_CUSTODY_PUBLISHER_SERVICE_CONFIG/);
 assert.throws(()=>createCustodyPublisherService({writeCredentials:{keyId:"synthetic",applicationKey:"never-accepted"}}),/HOLD_CUSTODY_PUBLISHER_SERVICE_CONFIG/);
});
