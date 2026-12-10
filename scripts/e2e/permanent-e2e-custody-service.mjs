// Composition of the isolated custody publisher. No listener, provisioning,
// write credential, or operational admission is created by this module.
import {createCustodyHttpHandler} from "./permanent-e2e-custody-http.mjs";
import {createCustodyOidcAuthenticator} from "./permanent-e2e-custody-oidc.mjs";
import {createCustodyPublisherAuthorization} from "./permanent-e2e-custody-publisher-authorization.mjs";
import {createCustodyHeadPublisher} from "./permanent-e2e-custody-head-publisher.mjs";
import {readJournalObject} from "./permanent-e2e-journal-b2-object.mjs";
const need=v=>{if(!v)throw Error("REJECTED")};
export function createCustodyPublisherService(options={}){
 try{
  need(options&&typeof options==="object"&&!Array.isArray(options));
  const allowed=["origin","expectedOriginSha256","repositoryId","ownerId","subject","githubReadToken","expectedE2E","expectedCustody","publicKey","privateKey","ledger","readScope","getObject","getRetention","githubFetcher","oidcFetcher","clock"];
  need(Object.keys(options).every(k=>allowed.includes(k)));
  const {origin,expectedOriginSha256,repositoryId,ownerId,subject,githubReadToken,expectedE2E,expectedCustody,publicKey,privateKey,ledger,readScope,getObject,getRetention,githubFetcher=fetch,oidcFetcher=fetch,clock=Date.now}=options;
  need([readScope,getObject,getRetention,githubFetcher,oidcFetcher,clock].every(v=>typeof v==="function"));
  need(ledger&&typeof ledger.read==="function"&&typeof ledger.reserveUpload==="function"&&typeof ledger.compareAndSet==="function");
  // The service accepts only read-only B2 adapters. Uploads are performed by
  // the separately authorized E2E writer, never by this publisher process.
  const custodyConfig=JSON.parse(expectedCustody);
  need(custodyConfig&&typeof custodyConfig.readerKeyIdSha256==="string"&&/^[a-f0-9]{64}$/.test(custodyConfig.readerKeyIdSha256));
  const expectedReaderKeyIdSha256=custodyConfig.readerKeyIdSha256;
  const verifiedReadScope=async mode=>{
   need(mode==="read");
   const r=await readScope(mode);
   need(r?.result==="PASS_JOURNAL_B2_AUTHENTICATED_SCOPE_ONLY"&&r.mode==="read"&&r.keyIdSha256===expectedReaderKeyIdSha256&&r.operationalAdmission==="NOT_ATTESTED"&&r.liveExecutionAuthorized===false);
   return r;
  };
  const authenticate=createCustodyOidcAuthenticator({repositoryId,ownerId,subject,fetcher:oidcFetcher,clock});
  const authorize=createCustodyPublisherAuthorization({
   githubReadToken,repositoryId,ownerId,expectedE2E,expectedCustody,origin,publicKey,
   fetcher:githubFetcher,clock
  });
  const verifyCandidate=async(binding,candidate,principal,request)=>{
   need(request?.operation==="cas"&&candidate?.nextSeq===((request.previous?.nextSeq??0)+1));
   const guard=async()=>{
    const r=await authorize(principal,request);
    need(r?.result==="PASS_CUSTODY_PUBLISHER_AUTHORIZATION_CONTRACT_ONLY"&&r.operationalAdmission==="NOT_ATTESTED");
   };
   return readJournalObject(binding,candidate.nextSeq,candidate.manifestSha256,candidate.reference,{
    guard,readScope:verifiedReadScope,getObject,getRetention,clock
   });
  };
  const publish=createCustodyHeadPublisher({ledger,privateKey,authorize,verifyCandidate,clock});
  return createCustodyHttpHandler({origin,expectedOriginSha256,authenticate,publish,clock});
 }catch{throw Error("HOLD_CUSTODY_PUBLISHER_SERVICE_CONFIG")}
}
