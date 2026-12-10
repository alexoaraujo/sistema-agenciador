// Adaptador Playwright interno. Sem launch, CLI ou autorização operacional.
import {e2eScope as s} from "./permanent-e2e-contract.mjs";
import {attachCallbackBoundary} from "./combined-callback.mjs";
import {expectSessionStatus} from "./permanent-e2e-browser-session.mjs";
const origin="https://"+s.alias;
const need=v=>{if(!v)throw Error("REJECTED")};
const validSecret=v=>typeof v==="string"&&v.length>0&&v.length<=1024&&!/[\u0000-\u001f\u007f]/.test(v);
const idpOrigin="https://web-sistema-agenciador.us.auth0.com";
function exactOrigin(url,expected){try{return new URL(url).origin===expected}catch{return false}}
async function formBoundary(locator,page){
 need(exactOrigin(page.url(),idpOrigin));
 const safe=await locator.evaluate(el=>{
  const form=el.closest("form");
  if(!form)return false;
  const target=new URL(form.action,document.URL);
  return target.origin===location.origin&&form.method.toLowerCase()==="post";
 });
 need(safe&&exactOrigin(page.url(),idpOrigin));
}
export async function loginPermanentAuth0(context,credentials,{guard,getToken}){
 let page;
 try{
  need(validSecret(credentials?.username)&&validSecret(credentials.password)&&typeof guard==="function"&&typeof getToken==="function");
  await guard();
  page=await context.newPage();
  const boundary=await attachCallbackBoundary(context,page,origin,getToken);
  await page.goto(origin+"/auth/login",{waitUntil:"domcontentloaded",timeout:30000});
  await page.waitForURL(u=>u.origin===idpOrigin,{timeout:30000});
  need(exactOrigin(page.url(),idpOrigin));
  const identifier=page.locator('input[name="username"]:visible, input[name="email"]:visible, input[type="email"]:visible').first();
  await identifier.waitFor({state:"visible",timeout:30000});
  await guard();await formBoundary(identifier,page);await identifier.fill(credentials.username);
  const password=page.locator('input[name="password"]:visible').first();
  if(!await password.isVisible()){
   const next=identifier.locator("xpath=ancestor::form[1]").locator('button[type="submit"]:visible,input[type="submit"]:visible').first();
   await formBoundary(identifier,page);await next.click({timeout:30000});
  }
  await password.waitFor({state:"visible",timeout:30000});
  await guard();await formBoundary(password,page);await password.fill(credentials.password);
  const submit=password.locator("xpath=ancestor::form[1]").locator('button[type="submit"]:visible,input[type="submit"]:visible').first();
  await guard();await formBoundary(password,page);
  const cb=await boundary.submitOnce(()=>submit.click({timeout:30000}));
  need(["GET","POST"].includes(cb.method)&&cb.status>=200&&cb.status<400);
  await page.waitForURL(u=>u.origin===origin&&u.pathname!=="/auth/callback",{timeout:30000,waitUntil:"domcontentloaded"});
  need(exactOrigin(page.url(),origin));await guard();
  return page;
 }catch{await page?.close().catch(()=>{});throw Error("HOLD_PERMANENT_AUTH0_LOGIN")}
}
export async function logoutPermanentAuth0(page,context,{guard,statusCheck=expectSessionStatus}){
 try{
  need(exactOrigin(page.url(),origin));
  await guard();
  await page.goto(origin+"/auth/logout",{waitUntil:"domcontentloaded",timeout:30000});
  await page.waitForURL(u=>u.origin===origin,{timeout:45000});
  need(exactOrigin(page.url(),origin));
  await statusCheck(context,origin,"/api/private/authorization","GET",401);
  for(const r of ["companies","drivers","vehicles","loads","freights"])await statusCheck(context,origin,"/api/private/operations/"+r,"GET",401);
  await guard();
  return 401;
 }catch{throw Error("HOLD_PERMANENT_AUTH0_LOGOUT")}
 finally{await page.close()}
}
export async function verifyNaturalSessionExpiry(context,{guard,clock=Date.now,sleep=ms=>new Promise(r=>setTimeout(r,ms)),statusCheck=expectSessionStatus}){
 try{
  await guard();await statusCheck(context,origin,"/api/private/authorization","GET",200);
  const start=clock();need(Number.isFinite(start));
  // No requests, cookie changes or logout during this interval.
  await sleep(70000);
  const end=clock();need(Number.isFinite(end)&&end-start>=70000&&end-start<=100000);
  await guard();
  await statusCheck(context,origin,"/api/private/authorization","GET",401);
  await statusCheck(context,origin,"/api/private/authorization","GET",401);
  return Object.freeze({result:"PASS_NATURAL_SESSION_EXPIRY_COMPONENT_ONLY",status:401,operationalAdmission:"NOT_ATTESTED"});
 }catch{throw Error("HOLD_NATURAL_SESSION_EXPIRY")}
}
