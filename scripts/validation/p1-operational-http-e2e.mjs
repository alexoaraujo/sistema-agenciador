// Synthetic HTTP + real PG19 SQL integration. No network to external providers, no credentials.
// Only the locally created, network-none CI container and its separate test database are accepted.
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {spawnSync} from "node:child_process";
import {handleOperational,guardedQuery} from "../../lib/operational-http.mjs";
const container=process.env.AGENCY_HTTP_TEST_CONTAINER||"";
assert.match(container,/^peos-pg19-[a-f0-9]{32}$/);
const inspect=spawnSync("docker",["inspect","--format","{{.HostConfig.NetworkMode}}",container],{encoding:"utf8"});
assert.equal(inspect.status,0);assert.equal(inspect.stdout.trim(),"none");
const db="agency_http_test";
const issuer="https://synthetic.invalid/",subject="fixture-owner";
const quote=x=>x===null?"NULL":typeof x==="number"?String(x):"'"+String(x).replaceAll("'","''")+"'";
function psql(user,input){
 const p=spawnSync("docker",["exec","-i",container,"psql","-X","-qAt","-v","ON_ERROR_STOP=1","-U",user,"-d",db],{input,encoding:"utf8",timeout:20000,maxBuffer:1024*1024});
 if(p.status!==0){const m=(p.stderr||"").match(/ERROR:\s+([0-9A-Z]{5}):/);const e=new Error("local SQL error");e.code=m?.[1];if(!e.code)console.error((p.stderr||"").slice(0,1500));throw e;}
 return p.stdout.trim().split("\n").at(-1);
}
assert.equal(psql("postgres","SELECT current_setting('server_version_num')::int / 10000;"),"19");
assert.equal(psql("agenciador_runtime_login","SELECT session_user;"),"agenciador_runtime_login");
const exec=(auth,op)=>JSON.parse(psql("agenciador_runtime_login",
 "\\set VERBOSITY verbose\nBEGIN;\nSET LOCAL ROLE agenciador_runtime;\nSET LOCAL standard_conforming_strings=on;\n"+
 "SELECT set_config('agency.issuer',"+quote(auth.issuer)+",true),set_config('agency.subject',"+quote(auth.subject)+",true);\n"+
 "PREPARE rq AS SELECT row_to_json(z) FROM ("+guardedQuery(op)+") z;\nEXECUTE rq"+(op.values.length?"("+op.values.map(quote).join(",")+")":"")+";\nCOMMIT;\n"));
let origin;
const server=createServer(async(incoming,outgoing)=>{
 try{
  const url=new URL(incoming.url,origin);
  const method=incoming.method;const chunks=[];for await(const c of incoming)chunks.push(c);
  const includeBody=!["GET","HEAD"].includes(method)&&(chunks.length>0||method==="DELETE");
  const req=new Request(url,{method,headers:incoming.headers,...(includeBody?{body:Buffer.concat(chunks)}:chunks.length?{body:Buffer.concat(chunks)}:{})});
  const mode=incoming.headers["x-synthetic-identity"];
  const res=await handleOperational(req,url.pathname.split("/").slice(4),{
   authorize:async()=>({status:mode==="anonymous"?401:mode==="other"?403:200,issuer,subject:mode==="db-denied"?"not-owner":subject,origin}),
   enabled:()=>mode!=="disabled",execute:exec
  });
  outgoing.writeHead(res.status,Object.fromEntries(res.headers));outgoing.end(await res.text());
 }catch(e){console.error("HARNESS_FAILURE",e.message);outgoing.writeHead(500);outgoing.end();}
});
await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));origin="http://127.0.0.1:"+server.address().port;
const prefix="/api/private/operations/";
async function req(method,path,expected,data,mode="owner",overrideOrigin=origin){
 const headers={"x-synthetic-identity":mode,"origin":overrideOrigin};
 if(data!==undefined)headers["content-type"]="application/json";
 const r=await fetch(origin+prefix+path,{method,headers,...(data===undefined?{}:{body:JSON.stringify(data)})});
 const value=await r.json();assert.equal(r.status,expected,method+" "+path+" "+JSON.stringify(value));assert.match(r.headers.get("cache-control"),/no-store/);return value.data;
}
const auditCount=()=>Number(psql("postgres","SELECT count(*) FROM agency.audit_events;"));
const before=auditCount();
const c={name:"HTTP synthetic company",city:"Santos",uf:"SP"};
const pickup="2026-12-01T12:00:00Z";
try{
 for(const name of ["companies","drivers","vehicles","loads","freights"]){
  await req("GET",name,401,undefined,"anonymous");await req("GET",name,403,undefined,"other");
  await req("POST",name,401,{},"anonymous");await req("POST",name,403,{},"other");
  await req("GET",name,503,undefined,"disabled");
 }
 await req("POST","companies",403,c,"db-denied");
 await req("POST","companies",403,c,"owner","https://untrusted.invalid");
 await req("POST","companies",400,{...c,archived_at:null});
 await req("GET","companies?limit=101",400);
 assert.equal(auditCount(),before);
 const company=(await req("POST","companies",201,c)).id;
 assert.equal((await req("GET","companies/"+company,200)).name,c.name);
 assert.ok((await req("GET","companies?limit=100",200)).some(x=>x.id===company));
 await req("PUT","companies/"+company,200,{...c,name:"HTTP company updated"});
 const driver=(await req("POST","drivers",201,{name:"HTTP synthetic driver"})).id;
 await req("GET","drivers/"+driver,200);
 assert.ok((await req("GET","drivers",200)).some(x=>x.id===driver));
 await req("PUT","drivers/"+driver,409,{name:"HTTP driver updated",availability:"available"});
 await req("POST","drivers/"+driver+"/documents",200,{});
 await req("PUT","drivers/"+driver,200,{name:"HTTP driver updated",availability:"available"});
 const v={driver_id:driver,kind:"truck",capacity_kg:15000,plate:"ZZZ9Z95"};
 const vehicle=(await req("POST","vehicles",201,v)).id;
 await req("GET","vehicles/"+vehicle,200);
 assert.ok((await req("GET","vehicles",200)).some(x=>x.id===vehicle));
 await req("PUT","vehicles/"+vehicle,200,{...v,capacity_kg:16000});
 await req("POST","vehicles/"+vehicle+"/documents",200,{});
 const l={company_id:company,origin:"Santos",destination:"Campinas",cargo:"HTTP synthetic cargo",weight_kg:10000,vehicle_kind:"truck",pickup_at:pickup,delivery_due_at:null};
 const load=(await req("POST","loads",201,l)).id;
 await req("GET","loads/"+load,200);
 assert.ok((await req("GET","loads",200)).some(x=>x.id===load));
 await req("PUT","loads/"+load,200,{...l,weight_kg:11000});
 const freightFields={driver_id:driver,vehicle_id:vehicle,freight_cents:100000,commission_cents:0,commission_payer:"contractor"};
 const freight=(await req("POST","freights",201,{load_id:load,...freightFields})).id;
 assert.equal((await req("GET","freights/"+freight,200)).freight_cents,"100000");
 assert.ok((await req("GET","freights",200)).some(x=>x.id===freight));
 // Busca real nos cinco módulos, com identidade sintética e SQL protegido.
 const beforeSearch=auditCount();
 for(const [resource,term,expectedId] of [
  ["companies","HTTP COMPANY UPDATED",company],
  ["drivers","HTTP DRIVER UPDATED",driver],
  ["vehicles","zzz9z95",vehicle],
  ["loads","SYNTHETIC CARGO",load],
  ["freights",freight,freight]
 ]){
  const query=resource+"?q="+encodeURIComponent(term)+"&limit=100";
  const matches=await req("GET",query,200);
  assert.ok(matches.some(row=>row.id===expectedId),resource+" deve localizar o registro");
  await req("GET",query,401,undefined,"anonymous");
  await req("GET",query,403,undefined,"db-denied");
  assert.deepEqual(await req("GET",resource+"?q="+encodeURIComponent("PEOS-NOMATCH-"+freight),200),[]);
 }
 // A entrada deve ser tratada literalmente, nunca como expressão SQL.
 assert.deepEqual(await req("GET","companies?q="+encodeURIComponent("' OR 1=1 --"),200),[]);
 assert.deepEqual(await req("GET","companies?q="+encodeURIComponent("%"),200),[]);
 await req("GET","companies?q=x&q=y",400);
 assert.equal(auditCount(),beforeSearch);
 console.log("PASS_HTTP_PG19_SEARCH_5_RESOURCES_RLS_LITERAL_QUERY_AND_NO_WRITES");
 const afterCreate=auditCount();
 await req("POST","freights",400,{load_id:load,...freightFields,freight_cents:100,commission_cents:101});
 await req("PUT","freights/"+freight,400,{...freightFields,freight_cents:100,commission_cents:101});
 assert.equal((await req("GET","freights/"+freight,200)).commission_cents,"0");
 assert.equal(auditCount(),afterCreate);
 await req("POST","freights",409,{load_id:load,...freightFields});
 await req("PUT","freights/"+freight,400,{...freightFields,received_cents:1});
 await req("DELETE","companies/"+company,400,{unexpected:true});
 await req("DELETE","companies/"+company,409);
 await req("GET","companies/00000000-0000-4000-8000-000000000000",404);
 assert.equal(auditCount(),afterCreate);
 await req("PUT","freights/"+freight,200,{...freightFields,freight_cents:110000});
 await req("POST","freights/"+freight+"/advance",200,{status:"negotiating"});
 await req("DELETE","freights/"+freight,200);
 assert.equal((await req("GET","freights/"+freight,200)).status,"cancelled");
 await req("DELETE","loads/"+load,200);
 await req("DELETE","vehicles/"+vehicle,200);
 await req("DELETE","drivers/"+driver,200);
 await req("DELETE","companies/"+company,200);
 for(const [name,id] of [["companies",company],["drivers",driver],["vehicles",vehicle],["loads",load]])assert.ok((await req("GET",name+"/"+id,200)).archived_at);
 const second=(await req("POST","companies",201,{...c,name:"HTTP lifecycle company"})).id;
 const d2=(await req("POST","drivers",201,{name:"HTTP lifecycle driver"})).id;
 await req("POST","drivers/"+d2+"/documents",200,{});
 await req("PUT","drivers/"+d2,200,{name:"HTTP lifecycle driver",availability:"available"});
 const v2=(await req("POST","vehicles",201,{...v,driver_id:d2,plate:"ZZZ9Z96"})).id;
 await req("POST","vehicles/"+v2+"/documents",200,{});
 const l2=(await req("POST","loads",201,{...l,company_id:second})).id;
 const f2=(await req("POST","freights",201,{load_id:l2,...freightFields,driver_id:d2,vehicle_id:v2,commission_cents:500})).id;
 // Paginação determinística sobre o conjunto filtrado, sem novas escritas.
 const searchBefore=auditCount();
 const allMatches=await req("GET","companies?q=HTTP&limit=100",200);
 assert.ok(allMatches.some(row=>row.id===company));
 assert.ok(allMatches.some(row=>row.id===second));
 assert.deepEqual(await req("GET","companies?q=HTTP&limit=1&offset=0",200),allMatches.slice(0,1));
 assert.deepEqual(await req("GET","companies?q=HTTP&limit=1&offset=1",200),allMatches.slice(1,2));
 assert.equal(auditCount(),searchBefore);
 console.log("PASS_HTTP_PG19_FILTERED_PAGINATION");
 // Mesmo conjunto filtrado: cursor exclusivo, sem duplicação nem alteração de estado.
 for(const [resource,term] of [["companies","HTTP"],["drivers","HTTP"],["vehicles","ZZZ9Z9"],["loads","HTTP"],["freights",""]]){
  const query=resource+"?q="+encodeURIComponent(term);
  const all=await req("GET",query+"&limit=100",200);
  assert.ok(all.length>=2);
  const first=await req("GET",query+"&limit=1",200);
  const second=await req("GET",query+"&limit=1&after="+first[0].id,200);
  assert.deepEqual(first,all.slice(0,1));
  assert.deepEqual(second,all.slice(1,2));
  assert.deepEqual(await req("GET",query+"&after="+all.at(-1).id,200),[]);
  await req("GET",query+"&after="+first[0].id,403,undefined,"db-denied");
  await req("GET",query+"&after="+first[0].id,401,undefined,"anonymous");
  await req("GET",query+"&after="+first[0].id+"&offset=0",400);
 }
 assert.equal(auditCount(),searchBefore);
 console.log("PASS_HTTP_PG19_CURSOR_5_RESOURCES_EQUIVALENCE_RLS_NO_WRITES");
 await req("POST","freights/"+f2+"/confirm",200,{});
 await req("POST","freights/"+f2+"/advance",200,{status:"collecting"});
 await req("POST","freights/"+f2+"/advance",200,{status:"in_transit"});
 const afterTransit=auditCount();
 await req("POST","freights/"+f2+"/advance",400,{status:"delivered"});
 await req("POST","freights/"+f2+"/advance",409,{status:"closed"});
 await req("POST","freights/"+f2+"/delivery",400,{reference:"fixture",sha256:"bad"});
 await req("DELETE","freights/"+f2,409);
 assert.equal(auditCount(),afterTransit);
 assert.equal((await req("GET","freights/"+f2,200)).status,"in_transit");
 await req("POST","freights/"+f2+"/delivery",200,{reference:"synthetic receipt",sha256:"a".repeat(64)});
 const afterProof=auditCount();
 await req("POST","freights/"+f2+"/delivery",200,{reference:"synthetic receipt",sha256:"a".repeat(64)});
 await req("POST","freights/"+f2+"/delivery",409,{reference:"different",sha256:"b".repeat(64)});
 assert.equal(auditCount(),afterProof);
 assert.equal((await req("GET","freights/"+f2,200)).delivery_sha256,"a".repeat(64));
 // Financial endpoints run with the same restricted role and guarded query.
 const summaryPath="freights/"+f2+"/commission";
 const receiptsPath="freights/"+f2+"/receipts";
 const receiptData={amount_cents:200,reference:"http-finance-partial",received_at:pickup};
 const snapshot=auditCount();
 await req("GET",summaryPath,401,undefined,"anonymous");
 await req("GET",summaryPath,403,undefined,"db-denied");
 await req("POST",receiptsPath,403,receiptData,"other");
 await req("POST",receiptsPath,403,receiptData,"owner","https://untrusted.invalid");
 await req("POST",receiptsPath,400,{...receiptData,amount_cents:0});
 await req("POST",receiptsPath,409,{...receiptData,amount_cents:501});
 assert.equal(auditCount(),snapshot);
 assert.equal((await req("GET",summaryPath,200)).pending_cents,"500");
 const receipt=(await req("POST",receiptsPath,201,receiptData)).id;
 assert.equal((await req("POST",receiptsPath,201,receiptData)).id,receipt);
 await req("POST",receiptsPath,409,{...receiptData,amount_cents:201});
 assert.equal((await req("GET",summaryPath,200)).received_cents,"200");
 const reversalPath="receipts/"+receipt+"/reversal";
 const reversalData={reference:"http-finance-reversal",reversed_at:pickup};
 await req("POST",reversalPath,403,reversalData,"db-denied");
 const reversal=(await req("POST",reversalPath,201,reversalData)).id;
 assert.equal((await req("POST",reversalPath,201,reversalData)).id,reversal);
 await req("POST",reversalPath,409,{...reversalData,reference:"http-finance-reversal-duplicate"});
 assert.equal((await req("GET",summaryPath,200)).received_cents,"0");
 await req("POST","freights/"+f2+"/advance",409,{status:"closed"});
 const finalReceipt=(await req("POST",receiptsPath,201,{...receiptData,amount_cents:500,reference:"http-finance-final"})).id;
 const summary=await req("GET",summaryPath,200);
 assert.equal(summary.commission_cents,"500");
 assert.equal(summary.received_cents,"500");
 assert.equal(summary.pending_cents,"0");
 assert.equal(auditCount(),snapshot+3);
 await req("POST","freights/"+f2+"/advance",200,{status:"closed"});
 await req("POST","receipts/"+finalReceipt+"/reversal",409,{reference:"http-closed-reversal",reversed_at:pickup});
 await req("POST",receiptsPath,409,{...receiptData,reference:"http-closed-receipt"});
 console.log("PASS_HTTP_FINANCIAL_RECEIPT_REVERSAL_IDEMPOTENCY_BALANCE_AND_CLOSURE");
 assert.equal((await req("GET","freights/"+f2,200)).status,"closed");
 const expected=new Map([[company,["company.created","company.updated","company.archived"]],[driver,["driver.created","driver.documents_checked","driver.updated","driver.archived"]],[vehicle,["vehicle.created","vehicle.updated","vehicle.documents_checked","vehicle.archived"]],[load,["load.created","load.updated","load.archived"]],[freight,["freight.created","freight.updated","freight.status.negotiating","freight.cancelled"]],[second,["company.created"]],[d2,["driver.created","driver.documents_checked","driver.updated"]],[v2,["vehicle.created","vehicle.documents_checked"]],[l2,["load.created"]],[f2,["freight.created","freight.confirmed","freight.status.collecting","freight.status.in_transit","freight.delivery.attested","freight.status.closed"]]]);
 expected.set(receipt,["commission.received"]);
 expected.set(reversal,["commission.reversed"]);
 expected.set(finalReceipt,["commission.received"]);
 for(const [id,events] of expected){const rows=JSON.parse(psql("postgres","SELECT coalesce(json_agg(event_type ORDER BY id),'[]') FROM agency.audit_events WHERE actor_subject='fixture-owner' AND entity_id="+quote(id)+"::uuid;"));assert.deepEqual(rows,events);}
 assert.equal(auditCount(),before+[...expected.values()].reduce((n,x)=>n+x.length,0));
 assert.equal(psql("postgres","SELECT count(*) FROM agency.commission_receipts;"),"2");
 assert.equal(psql("postgres","SELECT count(*) FROM agency.commission_reversals;"),"1");
 console.log("PASS_HTTP_PG19_CRUD_5_RESOURCES_AUTHORIZATION_AUDIT_AND_FAILED_WRITE_ROLLBACK");
}finally{await new Promise(resolve=>server.close(resolve));}
