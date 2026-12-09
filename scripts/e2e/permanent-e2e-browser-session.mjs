// Componentes internos de sessão Playwright. Sem CLI, launch, login ou workflow live.
// O controlador protegido futuro deve fixar os adaptadores e validar os gates reais.
import {e2eScope as s,resources} from "./permanent-e2e-contract.mjs";
const need=(ok)=>{if(!ok)throw Error("SESSION_REJECTED")};
const api="/api/private/authorization";
const operations="/api/private/operations/";
const allowedPaths=new Set([api,...resources.map(r=>operations+r)]);
const permittedStatuses=new Set([200,401,403,503]);
function verifyOrigin(origin){
 need(origin==="https://"+s.alias);
 return origin;
}
// Usa a APIRequestContext do mesmo BrowserContext da sessão.
// Não habilitar redirects, cookies externos, retry ou respostas em log.
export async function expectSessionStatus(context,origin,path,method,status){
 try{
  verifyOrigin(origin);
  need(allowedPaths.has(path)&&["GET","POST"].includes(method)&&permittedStatuses.has(status));
  // POST somente teste de negativa de autorização; nunca criar fixture aqui.
  need(method==="GET"||path!==api&&[401,403].includes(status));
  const response=await context.request.fetch(origin+path,{method,maxRedirects:0,maxRetries:0,timeout:15000,failOnStatusCode:false,...(method==="POST"?{data:{}}:{})});
  try{need(response.url()===origin+path&&response.status()===status)}finally{await response.dispose()}
  return status;
 }catch{throw Error("HOLD_PERMANENT_BROWSER_STATUS")}
}
export async function verifySessionDenials(context,origin,status){
 need(status===401||status===403);
 await expectSessionStatus(context,origin,api,"GET",status);
 const observed={};
 for(const r of resources){
  const path=operations+r;
  await expectSessionStatus(context,origin,path,"GET",status);
  await expectSessionStatus(context,origin,path,"POST",status);
  observed[r]=status;
 }
 return Object.freeze(observed);
}
async function withContext(browser,seen,operation){
 const context=await browser.newContext({serviceWorkers:"block",acceptDownloads:false,ignoreHTTPSErrors:false});
 need(context&&typeof context.close==="function"&&!seen.has(context));
 seen.add(context);
 try{return await operation(context)}finally{await context.close()}
}
// Separação de sessões: os adaptadores de login/logout e guard são contratos,
// ainda não são adaptadores Auth0 reais. Não aceitar este resultado como recibo.
export async function exerciseSessionContexts(browser,origin,adapters){
 try{
  verifyOrigin(origin);
  need(browser&&typeof browser.newContext==="function"&&["guard","establish","login","logout"].every(k=>typeof adapters?.[k]==="function"));
  const seen=new Set();
  const guard=async()=>{const r=await adapters.guard();need(r?.result==="PASS_E2E_SESSION_GUARD_CONTRACT_ONLY"&&r.operationalAdmission==="NOT_ATTESTED")};
  const establish=async c=>{await guard();await adapters.establish(c)};
  const anonymous=await withContext(browser,seen,async c=>{await establish(c);return verifySessionDenials(c,origin,401)});
  const nonOwner=await withContext(browser,seen,async c=>{
   await establish(c);await guard();await adapters.login(c,"nonOwner");
   const denials=await verifySessionDenials(c,origin,403);
   await guard();await adapters.logout(c,"nonOwner");
   await expectSessionStatus(c,origin,api,"GET",401);
   return denials;
  });
  await withContext(browser,seen,async c=>{
   await establish(c);await guard();await adapters.login(c,"owner");
   await expectSessionStatus(c,origin,api,"GET",200);
   for(const r of resources)await expectSessionStatus(c,origin,operations+r,"GET",200);
   await guard();await adapters.logout(c,"owner");
   await expectSessionStatus(c,origin,api,"GET",401);
  });
  await guard();
  return Object.freeze({result:"PASS_PERMANENT_BROWSER_SESSION_CONTRACT_ONLY",anonymous,nonOwner,owner:200,nonOwnerLogout:401,ownerLogout:401,operationalAdmission:"NOT_ATTESTED",liveExecutionAuthorized:false});
 }catch{throw Error("HOLD_PERMANENT_BROWSER_SESSION")}
}
