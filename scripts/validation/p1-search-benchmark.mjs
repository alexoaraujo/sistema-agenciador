// Medições sintéticas de busca em PG19, sem acesso a provedores externos.
// Só aceita o container local auditado e o clone descartável criado pelo CI.
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {createHash} from "node:crypto";
import {operation,guardedQuery} from "../../lib/operational-http.mjs";

const container=process.env.AGENCY_HTTP_TEST_CONTAINER??"";
const image=process.env.AGENCY_PG_IMAGE_ID??"";
assert.match(container,/^peos-pg19-[a-f0-9]{32}$/);
assert.match(image,/^sha256:[a-f0-9]{64}$/);
const inspect=spawnSync("docker",["inspect","--format","{{.HostConfig.NetworkMode}} {{.Image}}",container],{encoding:"utf8",timeout:10000});
assert.equal(inspect.status,0);
assert.equal(inspect.stdout.trim(),"none "+image);
const db="agency_search_bench";
function sql(user,input){
 const result=spawnSync("docker",["exec","-i",container,"psql","-X","-qAt","-v","ON_ERROR_STOP=1","-U",user,"-d",db],{input,encoding:"utf8",timeout:40000,maxBuffer:4*1024*1024});
 assert.equal(result.status,0,"Falha SQL no benchmark sintético: "+(result.stderr??"").slice(0,500));
 return result.stdout.trim();
}
assert.equal(sql("postgres","SELECT current_database() || ':' || (current_setting('server_version_num')::int / 10000)::text;"),db+":19");
assert.equal(sql("agenciador_runtime_login","SELECT session_user;"),"agenciador_runtime_login");
const count=10000;
// Carga determinística. A escrita administrativa ocorre somente no clone isolado.
sql("postgres",`BEGIN;
SET LOCAL statement_timeout='30s';
INSERT INTO agency.companies(id,name,city,uf)
 SELECT md5('bench-company-'||i)::uuid,'PEOS BENCH empresa '||i,'Santos','SP' FROM generate_series(1,10000) i;
INSERT INTO agency.drivers(id,name)
 SELECT md5('bench-driver-'||i)::uuid,'PEOS BENCH motorista '||i FROM generate_series(1,10000) i;
INSERT INTO agency.vehicles(id,driver_id,kind,capacity_kg,plate)
 SELECT md5('bench-vehicle-'||i)::uuid,md5('bench-driver-'||i)::uuid,'PEOS BENCH truck',10000,'PES'||lpad((i-1)::text,4,'0') FROM generate_series(1,10000) i;
INSERT INTO agency.loads(id,company_id,origin,destination,cargo,weight_kg,vehicle_kind,pickup_at)
 SELECT md5('bench-load-'||i)::uuid,md5('bench-company-'||i)::uuid,'Santos','Campinas','PEOS BENCH carga',9000,'truck','2026-12-01T12:00:00Z' FROM generate_series(1,10000) i;
INSERT INTO agency.freights(id,load_id,freight_cents,commission_cents,commission_payer)
 SELECT md5('bench-freight-'||i)::uuid,md5('bench-load-'||i)::uuid,10000,1000,'contractor' FROM generate_series(1,10000) i;
COMMIT;
ANALYZE agency.companies;
ANALYZE agency.drivers;
ANALYZE agency.vehicles;
ANALYZE agency.loads;
ANALYZE agency.freights;`);
const quote=v=>typeof v==="number"?String(v):"'"+String(v).replaceAll("'","''")+"'";
const resources=[["companies","company","PEOS BENCH"],["drivers","driver","PEOS BENCH"],["vehicles","vehicle","PEOS BENCH"],["loads","load","PEOS BENCH"],["freights","freight","available"]];
const uuid=kind=>createHash("md5").update("bench-"+kind+"-5000").digest("hex").replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/,"$1-$2-$3-$4-$5");
function execute(op,explain=false){
 const prefix="BEGIN READ ONLY;\nSET LOCAL ROLE agenciador_runtime;\nSET LOCAL standard_conforming_strings=on;\nSET LOCAL statement_timeout='20s';\nSET LOCAL agency.issuer='https://synthetic.invalid/';\nSET LOCAL agency.subject='fixture-owner';\n";
 const prepare="PREPARE rq AS SELECT row_to_json(z) FROM ("+guardedQuery(op)+") z;\n";
 const query=(explain?"EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ":"")+"EXECUTE rq("+op.values.map(quote).join(",")+");\nROLLBACK;\n";
 return JSON.parse(sql("agenciador_runtime_login",prefix+prepare+query));
}
function planNodes(plan){
 const selected=[{type:plan["Node Type"],relation:plan["Relation Name"]??null,rows:plan["Actual Rows"]??0,loops:plan["Actual Loops"]??0,removed:plan["Rows Removed by Filter"]??0}];
 for(const child of plan.Plans??[])selected.push(...planNodes(child));
 return selected;
}
let measured=0;
for(const [resource,kind,common] of resources){
 const total=Number(sql("postgres","SELECT count(*) FROM agency."+resource+";"));
 assert.ok(total>=count&&total<=count+10);
 for(const [scenario,term,offset,expected] of [["seletivo",uuid(kind),0,1],["comum",common,0,100],["ausente","PEOS-SEARCH-NO-MATCH",0,0],["offset-profundo",common,5000,100]]){
  const params=new URLSearchParams({q:term,limit:"100",offset:String(offset)});
  const op=await operation(new Request("https://synthetic.invalid/"+resource+"?"+params),[resource]);
  const data=execute(op);
  assert.equal(data.ready,true);
  assert.equal(data.allowed,true);
  assert.ok(Array.isArray(data.payload));
  assert.equal(data.payload.length,expected);
  const plan=execute(op,true);
  assert.equal(plan.length,1);
  const stats=plan[0],root=stats.Plan;
  assert.ok(root&&Number.isFinite(stats["Execution Time"])&&Number.isFinite(root["Total Cost"]));
  const nodes=planNodes(root);
  assert.ok(nodes.some(n=>n.relation===resource&&n.loops>0),"A consulta precisa executar a leitura da tabela");
  console.log("PEOS_SEARCH_PLAN "+JSON.stringify({resource,scenario,total,returned:expected,planningMs:stats["Planning Time"],executionMs:stats["Execution Time"],cost:root["Total Cost"],sharedHit:root["Shared Hit Blocks"],sharedRead:root["Shared Read Blocks"],nodes}));
  measured++;
 }
}
assert.equal(measured,20);
console.log("PASS_SYNTHETIC_PG19_SEARCH_EXPLAIN_20_CASES_NOT_PRODUCTION_SLA");


// Comparação pareada na mesma carga, mesmo filtro e mesma página lógica.
// A obtenção prévia do cursor não faz parte da latência da página seguinte.
let pairs=0;
for(const [resource,,common] of resources){
 const build=async params=>operation(new Request("https://synthetic.invalid/"+resource+"?"+new URLSearchParams(params)),[resource]);
 const previous=execute(await build({q:common,limit:"1",offset:"4999"}));
 assert.equal(previous.ready,true);assert.equal(previous.allowed,true);assert.equal(previous.payload.length,1);
 const offset=await build({q:common,limit:"100",offset:"5000"});
 const cursor=await build({q:common,limit:"100",after:previous.payload[0].id});
 const expected=execute(offset),actual=execute(cursor);
 assert.equal(expected.ready,true);assert.equal(expected.allowed,true);
 assert.equal(expected.payload.length,100);assert.deepEqual(actual,expected);
 const results={offset:[],cursor:[]};
 for(let trial=0;trial<3;trial++){
  for(const mode of trial%2===0?["offset","cursor"]:["cursor","offset"]){
   const stats=execute(mode==="offset"?offset:cursor,true)[0],plan=stats.Plan;
   assert.ok(Number.isFinite(stats["Execution Time"])&&Number.isFinite(plan["Total Cost"]));
   results[mode].push({ms:stats["Execution Time"],cost:plan["Total Cost"],hit:plan["Shared Hit Blocks"],read:plan["Shared Read Blocks"],nodes:planNodes(plan).filter(n=>n.relation===resource)});
  }
 }
 console.log("PEOS_CURSOR_COMPARISON "+JSON.stringify({resource,offset:5000,limit:100,trials:3,results}));
 pairs++;
}
assert.equal(pairs,5);
console.log("PASS_SYNTHETIC_PG19_CURSOR_EQUIVALENCE_5_RESOURCES_30_MEASUREMENTS");
