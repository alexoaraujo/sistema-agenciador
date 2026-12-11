// Composição do núcleo browser E2E. Não é workflow live nem recibo final.
// Guard, custódia durável, browser e token OIDC devem ser instalados pelo
// executor protegido. Overrides de adaptadores são exclusivamente para teste.
import {e2eScope as s,resources,verifyE2EExecutor,verifyE2EAuthorization} from "./permanent-e2e-contract.mjs";
import {expectSessionStatus,verifySessionDenials} from "./permanent-e2e-browser-session.mjs";
import {loginPermanentAuth0,logoutPermanentAuth0,verifyNaturalSessionExpiry} from "./permanent-e2e-auth0-browser.mjs";
import {withTemporaryNonOwner} from "./permanent-e2e-auth0-user.mjs";
import {createRenewableOwnerSession} from "./permanent-e2e-owner-renewal.mjs";
import {exerciseRenewablePermanentCrud} from "./permanent-e2e-crud.mjs";
const origin="https://"+s.alias,api="/api/private/authorization",ops="/api/private/operations/";
const need=v=>{if(!v)throw Error("REJECTED")};
const keys=["controller","candidate","deployment","runId","attempt"];
const credential=v=>typeof v==="string"&&v.length>0&&v.length<=1024&&!/[\u0000-\u001f\u007f]/.test(v);
export async function exercisePermanentBrowserCore(e,checkout,x,{browser,guard:providerGuard,establish,getToken,journal,auditRead,clock=Date.now,adapters={}}={}){
 try{
  verifyE2EExecutor(e,checkout,x);
  const raw=e.PEOS_PERMANENT_E2E_AUTHORIZATION;
  const owner=e.AGENCY_OWNER_SUB,credentials={username:e.AUTH0_OWNER_USERNAME,password:e.AUTH0_OWNER_PASSWORD};
  need(/^auth0\|[A-Za-z0-9_-]{1,200}$/.test(owner??"")&&credential(credentials.username)&&credential(credentials.password));
  need(browser&&typeof browser.newContext==="function"&&[providerGuard,establish,getToken,journal,auditRead,clock].every(f=>typeof f==="function"));
  const a={login:loginPermanentAuth0,logout:logoutPermanentAuth0,expiry:verifyNaturalSessionExpiry,temporary:withTemporaryNonOwner,...adapters};
  need(Object.keys(a).length===4&&Object.values(a).every(f=>typeof f==="function"));
  const guard=async()=>{
   verifyE2EExecutor(e,checkout,x);verifyE2EAuthorization(raw,e.PEOS_PERMANENT_E2E_AUTHORIZATION,x,clock());
   await providerGuard();
   verifyE2EAuthorization(raw,e.PEOS_PERMANENT_E2E_AUTHORIZATION,x,clock());
   need(owner===e.AGENCY_OWNER_SUB&&credentials.username===e.AUTH0_OWNER_USERNAME&&credentials.password===e.AUTH0_OWNER_PASSWORD);
  };
  const seen=new Set(),pages=new WeakMap();
  const isolated={newContext:async options=>{await guard();const c=await browser.newContext(options);need(c&&typeof c.close==="function"&&!seen.has(c));seen.add(c);return c}};
  const withContext=async fn=>{
   const c=await isolated.newContext({serviceWorkers:"block",acceptDownloads:false,ignoreHTTPSErrors:false});
   try{await establish(c);await guard();return await fn(c)}finally{await c.close()}
  };
  const opts={guard,getToken};
  const statusCheck=(c,o,p,m,status)=>expectSessionStatus(c,o,p,m,status,opts);
  const login=async(c,creds)=>{await guard();const p=await a.login(c,creds,opts);need(p&&typeof p.close==="function");pages.set(c,p);return p};
  const logout=async(c,p)=>{need(await a.logout(p,c,{guard,statusCheck})===401);await guard();return 401};
  const anonymous=await withContext(c=>verifySessionDenials(c,origin,401,opts));
  const temporary=await a.temporary(e,{guard,journal,operation:creds=>withContext(async c=>{
   const p=await login(c,creds);
   const denials=await verifySessionDenials(c,origin,403,opts);
   await logout(c,p);
   return {denials,logout:401};
  })});
  need(temporary?.result==="PASS_TEMPORARY_USER_LIFECYCLE_COMPONENT_ONLY"&&temporary.operationalAdmission==="NOT_ATTESTED"&&temporary.temporaryUserCleanup==="PASS"&&temporary.operationResult?.logout===401&&resources.every(r=>temporary.operationResult.denials?.[r]===403));
  const session=createRenewableOwnerSession(isolated,{guard,establish,getToken,login:c=>login(c,credentials)});
  let crud;
  try{
   let c=await session.ensure();
   for(const r of resources){c=await session.ensure();await statusCheck(c,origin,ops+r,"GET",200)}
   crud=await exerciseRenewablePermanentCrud(session,{guard,journal,auditRead,owner,runId:x.runId,attempt:x.attempt,clock,getToken});
   need(crud.result==="PASS_PERMANENT_CRUD_COMPONENT_ONLY"&&crud.fixtureCleanup==="PASS"&&crud.operationalAdmission==="NOT_ATTESTED"&&crud.liveExecutionAuthorized===false);
   c=await session.ensure();await logout(c,pages.get(c));
  }finally{await session.close()}
  const natural=await withContext(async c=>{
   const p=await login(c,credentials);await p.close(); // não manter página ativa durante a espera
   return a.expiry(c,{guard,statusCheck,clock});
  });
  need(natural?.result==="PASS_NATURAL_SESSION_EXPIRY_COMPONENT_ONLY"&&natural.status===401&&natural.operationalAdmission==="NOT_ATTESTED");
  await guard();
  const evidence={anonymous:401,nonOwner:403,owner:200,resources:Object.fromEntries(resources.map(r=>[r,{anonymous:anonymous[r],nonOwner:temporary.operationResult.denials[r],...crud.resources[r]}])),nonOwnerLogout:401,ownerLogout:401,naturalSessionExpiry:401,temporaryUserCleanup:"PASS",fixtureCleanup:"PASS",audit:"PASS"};
  // Ainda faltam expiração da autorização operacional, deployment final
  // desativado e custódia externa. Nunca preencher esses campos por inferência.
  return Object.freeze({result:"PASS_PERMANENT_BROWSER_CORE_COMPONENT_ONLY",binding:Object.freeze(Object.fromEntries(keys.map(k=>[k,x[k]]))),evidence,operationalAdmission:"NOT_ATTESTED",liveExecutionAuthorized:false});
 }catch{throw Error("HOLD_PERMANENT_BROWSER_CORE")}
}
