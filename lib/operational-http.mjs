// HTTP boundary shared by Next.js and the isolated PG19 integration harness.
import { guardSql } from "./operational-guard.mjs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_BODY = 16384;
const field = (name, type, rule) => ({name,type,rule});
const str = (name, max=200) => field(name,"text",v => typeof v==="string" && v.trim()===v && v.length>0 && v.length<=max && !/[\u0000-\u001f\u007f]/.test(v));
const id = (name, nullable=false) => field(name,"uuid",v => (nullable&&v===null)||(typeof v==="string"&&UUID.test(v)));
const num = (name, type, min, max) => field(name,type,v => Number.isSafeInteger(v)&&v>=min&&v<=max);
const choice = (name, values) => field(name,"text",v=>values.includes(v));
function validTimestamp(value) {
 if (typeof value !== "string") return false;
 const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|([+-])(\d{2}):(\d{2}))$/.exec(value);
 if (!match) return false;
 const [year,month,day,hour,minute,second] = match.slice(1,7).map(Number);
 if (year < 1 || month < 1 || month > 12 || hour > 23 || minute > 59 || second > 59) return false;
 if (match[8] !== "Z" && (Number(match[10]) > 15 || Number(match[11]) > 59)) return false;
 const calendar = new Date(0);
 calendar.setUTCFullYear(year, month - 1, day);
 calendar.setUTCHours(hour, minute, second, 0);
 if (calendar.getUTCFullYear() !== year || calendar.getUTCMonth() !== month - 1 ||
     calendar.getUTCDate() !== day || calendar.getUTCHours() !== hour ||
     calendar.getUTCMinutes() !== minute || calendar.getUTCSeconds() !== second) return false;
 return Number.isFinite(Date.parse(value));
}
const date = (name, nullable=false) => field(name,"timestamptz",v => (nullable&&v===null)||validTimestamp(v));
const company=[str("name"),str("city"),choice("uf",["AC","AL","AP","AM","BA","CE","DF","ES","GO","MA","MT","MS","MG","PA","PB","PR","PE","PI","RJ","RN","RS","RO","RR","SC","SP","SE","TO"])];
const driver=[str("name")];
const vehicle=[id("driver_id"),str("kind"),num("capacity_kg","integer",1,2147483647),field("plate","text",v=>typeof v==="string"&&/^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/.test(v))];
const load=[id("company_id"),str("origin"),str("destination"),str("cargo",1000),num("weight_kg","integer",1,2147483647),str("vehicle_kind"),date("pickup_at"),date("delivery_due_at",true)];
const freight=[id("driver_id",true),id("vehicle_id",true),num("freight_cents","bigint",0,Number.MAX_SAFE_INTEGER),num("commission_cents","bigint",0,Number.MAX_SAFE_INTEGER),choice("commission_payer",["contractor","carrier","other"])];
const searchColumns = new Map([
 ["companies",["id::text","name","city","uf"]],
 ["drivers",["id::text","name","availability"]],
 ["vehicles",["id::text","plate","kind"]],
 ["loads",["id::text","origin","destination","cargo","vehicle_kind"]],
 ["freights",["id::text","status","commission_payer","load_id::text","driver_id::text","vehicle_id::text"]]
]);
const specs = new Map([
 ["companies",{table:"companies",columns:"id,name,city,uf,archived_at,created_at",create:"create_company",update:"update_company",remove:"archive_company",createFields:company,updateFields:company}],
 ["drivers",{table:"drivers",columns:"id,name,availability,documents_checked_at,archived_at,created_at",create:"create_driver",update:"update_driver",remove:"archive_driver",createFields:driver,updateFields:[...driver,choice("availability",["available","busy","unavailable"])],documents:"attest_driver_documents"}],
 ["vehicles",{table:"vehicles",columns:"id,driver_id,kind,capacity_kg,plate,documents_checked_at,archived_at",create:"create_vehicle",update:"update_vehicle",remove:"archive_vehicle",createFields:vehicle,updateFields:vehicle,documents:"attest_vehicle_documents"}],
 ["loads",{table:"loads",columns:"id,company_id,origin,destination,cargo,weight_kg,vehicle_kind,pickup_at,delivery_due_at,created_at,archived_at",create:"create_load",update:"update_load",remove:"archive_load",createFields:load,updateFields:load}],
 ["freights",{table:"freights",columns:"id,load_id,driver_id,vehicle_id,status,freight_cents::text AS freight_cents,commission_cents::text AS commission_cents,received_cents::text AS received_cents,commission_payer,created_at,delivery_reference,delivery_sha256,delivery_attested_at,delivery_attested_by",create:"create_freight",update:"update_freight",remove:"cancel_freight",createFields:[id("load_id"),...freight],updateFields:freight}]
]);
const response=(status,body)=>Response.json(body,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
class BadRequest extends Error { constructor(status=400){super("invalid request");this.status=status;} }
async function body(req,fields){
 if(!/^application\/json(?:\s*;|$)/i.test(req.headers.get("content-type")||""))throw new BadRequest(415);
 const declared=req.headers.get("content-length");
 if(declared!==null&&(!/^\d+$/.test(declared)||Number(declared)>MAX_BODY))throw new BadRequest(413);
 if(!req.body)throw new BadRequest();
 const reader=req.body.getReader();let total=0;const chunks=[];
 try{for(;;){const {value,done}=await reader.read();if(done)break;total+=value.byteLength;if(total>MAX_BODY){await reader.cancel();throw new BadRequest(413);}chunks.push(value);}}
 finally{reader.releaseLock();}
 const buf=new Uint8Array(total);let offset=0;for(const c of chunks){buf.set(c,offset);offset+=c.length;}
 let data;try{data=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(buf));}catch{throw new BadRequest();}
 if(!data||Array.isArray(data)||typeof data!=="object"||Object.keys(data).length!==fields.length||fields.some(f=>!Object.hasOwn(data,f.name)||!f.rule(data[f.name])))throw new BadRequest();
 return fields.map(f=>data[f.name]);
}

async function assertEmptyBody(req){
 const declared=req.headers.get("content-length");
 if(declared!==null&&(!/^\d+$/.test(declared)||Number(declared)!==0))throw new BadRequest();
 if(!req.body)return;
 const reader=req.body.getReader();
 try{
  for(;;){
   const {value,done}=await reader.read();
   if(done)break;
   if((value?.byteLength??0)>0){await reader.cancel();throw new BadRequest();}
  }
 }finally{reader.releaseLock();}
}
function validateFreightCeiling(fields, values){
 const freightIndex=fields.findIndex(f=>f.name==="freight_cents");
 const commissionIndex=fields.findIndex(f=>f.name==="commission_cents");
 if(freightIndex>=0&&commissionIndex>=0&&values[commissionIndex]>values[freightIndex])throw new BadRequest();
}

function validateLoadWindow(fields, values){
 const pickupIndex=fields.findIndex(f=>f.name==="pickup_at");
 const dueIndex=fields.findIndex(f=>f.name==="delivery_due_at");
 if(pickupIndex>=0&&dueIndex>=0&&values[dueIndex]!==null&&
    Date.parse(values[dueIndex])<Date.parse(values[pickupIndex]))throw new BadRequest();
}
function validateFreightPair(fields, values){
 const driverIndex=fields.findIndex(f=>f.name==="driver_id");
 const vehicleIndex=fields.findIndex(f=>f.name==="vehicle_id");
 if(driverIndex>=0&&vehicleIndex>=0&&
    (values[driverIndex]===null)!==(values[vehicleIndex]===null))throw new BadRequest();
}

function call(fn,fields,values,created){
 const args=fields.map((f,i)=>"$"+(i+1)+"::"+f.type).join(",");
 const select=created?"SELECT jsonb_build_object('id',agency."+fn+"("+args+"))":"SELECT jsonb_build_object('id',$1::uuid) FROM agency."+fn+"("+args+")";
 return {select,values,status:created?201:200};
}
const key=id("id");
export async function operation(req,segments){
 const [resource,record,action]=segments;
 const method=req.method;
 const search=new URL(req.url).searchParams;
 // Financial writes use only existing audited routines; never grant ledger reads.
 if(resource==="receipts"){
  if(segments.length!==3||!UUID.test(record??"")||action!=="reversal")throw new BadRequest(404);
  if(method!=="POST")throw new BadRequest(405);
  if(search.size)throw new BadRequest();
  const fields=[str("reference"),date("reversed_at")];
  return call("reverse_commission_receipt",[key,...fields],[record,...await body(req,fields)],true);
 }
 const spec=specs.get(resource);
 if(!spec||segments.length>3||segments.length===0||(record!==undefined&&!UUID.test(record)))throw new BadRequest(404);
 if(resource==="freights"&&record&&action==="commission"){
  if(method!=="GET")throw new BadRequest(405);
  if(search.size)throw new BadRequest();
  return {select:"SELECT jsonb_build_object('id',id,'status',status,'commission_cents',commission_cents::text,'received_cents',received_cents::text,'pending_cents',(commission_cents-received_cents)::text) FROM agency.freights WHERE id=$1::uuid",values:[record],status:200};
 }
 if(resource==="freights"&&record&&action==="receipts"){
  if(method!=="POST")throw new BadRequest(405);
  if(search.size)throw new BadRequest();
  const fields=[num("amount_cents","bigint",1,Number.MAX_SAFE_INTEGER),str("reference"),date("received_at")];
  return call("record_commission_receipt",[key,...fields],[record,...await body(req,fields)],true);
 }
 if(method==="GET"&&!action){
  if(record){
   if(search.size)throw new BadRequest();
   return {select:"SELECT to_jsonb(x) FROM (SELECT "+spec.columns+" FROM agency."+spec.table+" WHERE id=$1::uuid) x",values:[record],status:200};
  }
  if([...search.keys()].some(k=>!["limit","offset","q","after"].includes(k))||search.getAll("limit").length>1||search.getAll("offset").length>1||search.getAll("q").length>1||search.getAll("after").length>1)throw new BadRequest();
  const after=search.get("after");
  if(after!==null&&(!UUID.test(after)||search.has("offset")))throw new BadRequest();
  const l=search.get("limit")??"50",o=search.get("offset")??"0",q=search.get("q")??"";
  if(!/^\d{1,3}$/.test(l)||!/^\d{1,7}$/.test(o)||Number(l)<1||Number(l)>100||Number(o)>1000000||
     q.length>100||q.trim()!==q||/[\u0000-\u001f\u007f]/.test(q))throw new BadRequest();
  const columns=searchColumns.get(resource);
  // Cursor opcional: preserva OFFSET e o formato de resposta dos clientes existentes.
  // O UUID é apenas uma posição na ordenação, nunca uma autorização.
  if(after!==null){
   const predicates=["id>$2::uuid"];
   if(q)predicates.push("("+columns.map(column=>"strpos(lower(coalesce(("+column+")::text,'')),lower($3::text))>0").join(" OR ")+")");
   return {select:"SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.id),'[]'::jsonb) FROM (SELECT "+spec.columns+" FROM agency."+spec.table+" WHERE "+predicates.join(" AND ")+" ORDER BY id LIMIT $1::integer) x",values:q?[Number(l),after,q]:[Number(l),after],status:200};
  }
  const filter=q?" WHERE ("+columns.map(column=>"strpos(lower(coalesce(("+column+")::text,'')),lower($3::text))>0").join(" OR ")+")":"";
  return {select:"SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.id),'[]'::jsonb) FROM (SELECT "+spec.columns+" FROM agency."+spec.table+filter+" ORDER BY id LIMIT $1::integer OFFSET $2::integer) x",values:q?[Number(l),Number(o),q]:[Number(l),Number(o)],status:200};
 }
 if(search.size)throw new BadRequest();
 if(method==="POST"&&!record){
  const values=await body(req,spec.createFields);
  if(resource==="freights"){validateFreightCeiling(spec.createFields,values);validateFreightPair(spec.createFields,values);}
  if(resource==="loads")validateLoadWindow(spec.createFields,values);
  return call(spec.create,spec.createFields,values,true);
 }
 if(method==="PUT"&&record&&!action){
  const fields=[key,...spec.updateFields];
  const values=[record,...await body(req,spec.updateFields)];
  if(resource==="freights"){validateFreightCeiling(fields,values);validateFreightPair(fields,values);}
  if(resource==="loads")validateLoadWindow(fields,values);
  return call(spec.update,fields,values,false);
 }
 if(method==="DELETE"&&record&&!action){await assertEmptyBody(req);return call(spec.remove,[key],[record],false);}
 if(method==="POST"&&record&&action==="documents"&&spec.documents){await body(req,[]);return call(spec.documents,[key],[record],false);}
 if(method==="POST"&&resource==="freights"&&record&&action==="confirm"){await body(req,[]);return call("confirm_freight",[key],[record],false);}
 if(method==="POST"&&resource==="freights"&&record&&action==="delivery"){
  const fields=[str("reference"),field("sha256","text",v=>typeof v==="string"&&/^[0-9a-f]{64}$/.test(v))];
  return call("confirm_delivery",[key,...fields],[record,...await body(req,fields)],false);
 }
 if(method==="POST"&&resource==="freights"&&record&&action==="advance"){
  // Delivery uses dedicated attestation; closing checks evidence and ledger.
  const fields=[choice("status",["available","negotiating","collecting","in_transit","closed"])];
  return call("advance_freight",[key,...fields],[record,...await body(req,fields)],false);
 }
 throw new BadRequest(405);
}
export function guardedQuery(op){
 // CASE short-circuits the scalar subquery. The operation and catalog/identity check share
 // the same transaction and database role; all values are bound, never interpolated.
 return "WITH guard AS MATERIALIZED ("+guardSql+") SELECT (restricted AND schema_ready) AS ready, allowed, CASE WHEN restricted AND schema_ready AND allowed THEN ("+op.select+") ELSE NULL END AS payload FROM guard";
}
export async function handleOperational(req,segments,deps){
 try{
  const auth=await deps.authorize();
  if(auth.status!==200)return response(auth.status,{error:auth.status===401?"unauthenticated":auth.status===403?"forbidden":"unavailable"});
  if(!deps.enabled())return response(503,{error:"operational_api_disabled"});
  if(!["GET","HEAD"].includes(req.method)&&req.headers.get("origin")!==auth.origin)return response(403,{error:"forbidden"});
  const op=await operation(req,segments);
  const result=await deps.execute(auth,op);
  if(!result||result.ready!==true)return response(503,{error:"unavailable"});
  if(result.allowed!==true)return response(403,{error:"forbidden"});
  if(result.payload===null)return response(404,{error:"not_found"});
  return response(op.status,{data:result.payload});
 }catch(e){
  if(e instanceof BadRequest)return response(e.status,{error:e.status===404?"not_found":e.status===405?"method_not_allowed":"invalid_request"});
  if(e?.code==="42501")return response(403,{error:"forbidden"});
  if(e?.code==="P0002")return response(404,{error:"not_found"});
  if(["23505","23503","55000","40001","40P01","P0001"].includes(e?.code))return response(409,{error:"conflict"});
  if(["22023","23514","23502","22P02","22007","22008","22003"].includes(e?.code))return response(400,{error:"invalid_request"});
  return response(503,{error:"unavailable"});
 }
}
