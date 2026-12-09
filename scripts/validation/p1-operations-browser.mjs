// Teste Chromium sintético do componente real, sem credenciais ou serviços externos.
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {join} from "node:path";
const origin="http://127.0.0.1:3007";
const require=createRequire(join(process.env.PLAYWRIGHT_HOME??"", "package.json"));
const {chromium}=require("playwright");
const browser=await chromium.launch({headless:true});
const resources=["companies","drivers","vehicles","loads","freights"];
const id=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const make=(name,n)=>({id:id(n),name:name+" "+String(n).padStart(2,"0"),city:"Santos",uf:"SP",availability:"available",plate:"PES0000",kind:"truck",origin:"Santos",destination:"Campinas",cargo:"sintético",status:"available",freight_cents:"10000",commission_cents:"1000",received_cents:"0"});
const data=Object.fromEntries(resources.map(r=>[r,Array.from({length:51},(_,i)=>make(r,i+1))]));
const calls=[];let invalid=false;let mutationCount=0;let delayedRelease;let delayedStarted;
const started=new Promise(resolve=>{delayedStarted=resolve;});
const release=new Promise(resolve=>{delayedRelease=resolve;});
try{
 const context=await browser.newContext({serviceWorkers:"block"});
 const page=await context.newPage();page.setDefaultTimeout(15000);
 const errors=[];
 page.on("pageerror",e=>errors.push(e.message));
 await context.route("**/*",async route=>{
  const req=route.request(),url=new URL(req.url());
  if(url.origin!==origin){await route.abort();return;}
  const prefix="/api/private/operations/";
  if(!url.pathname.startsWith(prefix)){await route.continue();return;}
  const resource=url.pathname.slice(prefix.length);
  assert.ok(resources.includes(resource));
  if(req.method()==="POST"){
   assert.equal(resource,"companies");
   assert.deepEqual(req.postDataJSON(),{name:"Empresa criada",city:"Santos",uf:"SP"});
   mutationCount++;data.companies.push(make("companies",52));
   await route.fulfill({status:201,json:{data:{id:id(52)}}});return;
  }
  assert.equal(req.method(),"GET");
  const limit=Number(url.searchParams.get("limit")),after=url.searchParams.get("after"),q=url.searchParams.get("q")??"";
  assert.ok(limit===26||limit===100);
  assert.equal(url.searchParams.has("offset"),false);
  calls.push({resource,limit,after,q});
  if(q==="lentidao"){delayedStarted();await release;try{await route.fulfill({status:200,json:{data:[]}});}catch{}return;}
  const rows=data[resource].filter(row=>(!after||row.id>after)&&(!q||row.name.toLowerCase().includes(q.toLowerCase()))).slice(0,limit);
  if(invalid&&after){await route.fulfill({status:200,json:{data:[make(resource,1)]}});return;}
  await route.fulfill({status:200,json:{data:rows}});
 });
 await page.goto(origin+"/peos-ui-fixture",{waitUntil:"domcontentloaded"});
 const table=page.locator("tbody tr");
 const nav=page.getByRole("navigation",{name:"Paginação de registros"});
 const next=nav.getByRole("button",{name:"Próxima"}),prev=nav.getByRole("button",{name:"Anterior"});
 async function pageNo(n){await nav.getByText("Página "+n,{exact:true}).waitFor();}
 async function enabled(button){await button.waitFor();assert.equal(await button.isEnabled(),true);}
 async function waitRows(n){await page.waitForFunction(n=>document.querySelectorAll("tbody tr").length===n,n);}
 await waitRows(25);await pageNo(1);assert.equal(await prev.isDisabled(),true);
 await enabled(next);await next.click();await pageNo(2);await waitRows(25);
 assert.ok(calls.some(c=>c.resource==="companies"&&c.after===id(25)));
 await next.click();await pageNo(3);await waitRows(1);assert.equal(await next.isDisabled(),true);
 await prev.click();await pageNo(2);await waitRows(25);
 await prev.click();await pageNo(1);await waitRows(25);
 // Resposta repetida deve falhar e não exibir dados regressivos.
 invalid=true;await next.click();await page.getByRole("alert").filter({hasText:"Limite do cursor inválido"}).waitFor();
 assert.equal(await table.count(),0);invalid=false;await prev.click();await waitRows(25);
 const search=page.getByRole("searchbox",{name:"Pesquisar registros"});
 const find=page.getByRole("button",{name:"Buscar",exact:true});
 await search.fill("companies 51");await find.click();await waitRows(1);await pageNo(1);assert.equal(await next.isDisabled(),true);
 await page.getByRole("button",{name:"Limpar",exact:true}).click();await waitRows(25);
 // Busca antiga cancelada não pode sobrescrever uma busca mais recente.
 await search.fill("lentidao");await find.click();await started;
 await search.fill("companies 51");await find.click();await waitRows(1);delayedRelease();
 assert.match(await table.first().innerText(),/companies 51/);
 await page.getByRole("button",{name:"Limpar",exact:true}).click();await waitRows(25);
 for(const [label,resource] of [["Motoristas","drivers"],["Veículos","vehicles"],["Cargas","loads"],["Fretes","freights"],["Empresas","companies"]]){
  await page.getByRole("navigation",{name:"Módulos"}).getByRole("button",{name:label,exact:true}).click();
  await pageNo(1);await waitRows(25);await next.click();await pageNo(2);await waitRows(25);
  assert.ok(calls.some(c=>c.resource===resource&&c.after===id(25)&&c.limit===26));
 }
 // A mutação bem-sucedida reinicia o cursor e busca novamente a primeira página.
 await page.getByLabel("Nome",{exact:true}).fill("Empresa criada");
 await page.getByLabel("Cidade",{exact:true}).fill("Santos");
 await page.getByLabel("UF",{exact:true}).selectOption("SP");
 await page.getByRole("button",{name:"Criar",exact:true}).click();
 await page.getByText("Registro criado.",{exact:true}).waitFor();await pageNo(1);await waitRows(25);
 assert.equal(mutationCount,1);assert.deepEqual(errors,[]);
 console.log("PASS_SYNTHETIC_CHROMIUM_CURSOR_UI_5_RESOURCES_NAVIGATION_RESET_STALE_RESPONSE_NO_PROVIDER");
 await context.close();
}finally{delayedRelease();await browser.close();}
