// Componente interno de renovação do proprietário. Sem launch ou credenciais.
// Só renova antes de uma operação, após GET 401; nunca repete mutações.
import {e2eScope as s} from "./permanent-e2e-contract.mjs";
const url="https://"+s.alias+"/api/private/authorization";
const need=v=>{if(!v)throw Error("REJECTED")};
const token=v=>typeof v==="string"&&v.length>0&&v.length<=8192&&!/\s|[\u0000-\u001f\u007f]/.test(v);
export function createRenewableOwnerSession(browser,{guard,establish,login,getToken}={}){
 need(browser&&typeof browser.newContext==="function"&&[guard,establish,login,getToken].every(f=>typeof f==="function"));
 let active,busy=false,closed=false,broken=false;
 const seen=new Set();
 const retire=async()=>{const c=active;active=undefined;if(c)await c.close()};
 const probe=async c=>{
  await guard();const credential=await getToken();need(token(credential));await guard();
  const r=await c.request.fetch(url,{method:"GET",headers:{"x-vercel-trusted-oidc-idp-token":credential},maxRedirects:0,maxRetries:0,timeout:15000,failOnStatusCode:false});
  try{need(r.url()===url&&[200,401].includes(r.status()));return r.status()}finally{await r.dispose()}
 };
 const open=async()=>{
  await guard();
  const c=await browser.newContext({serviceWorkers:"block",acceptDownloads:false,ignoreHTTPSErrors:false});
  need(c&&typeof c.close==="function"&&!seen.has(c));seen.add(c);active=c;
  await establish(c);await guard();await login(c);
  need(await probe(c)===200);await guard();
  return c;
 };
 return Object.freeze({
  // O chamador futuro deve usar o contexto retornado somente uma vez, sob
  // guard. A troca de contexto não é retry de um POST/PUT/DELETE anterior.
  ensure:async()=>{
   if(closed||broken||busy)throw Error("HOLD_OWNER_SESSION_RENEWAL");
   busy=true;
   try{
    if(!active)return await open();
    if(await probe(active)===200){await guard();return active}
    await retire();return await open();
   }catch{broken=true;try{await retire()}catch{}throw Error("HOLD_OWNER_SESSION_RENEWAL")}
   finally{busy=false}
  },
  // Logout verificado é responsabilidade separada do controlador.
  close:async()=>{need(!busy&&!closed);closed=true;await retire()}
 });
}
