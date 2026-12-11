// Rotinas fixas para as cinco APIs. Apenas componentes; sem CLI live.
// O guard, o journal durável e o leitor de auditoria precisam ser ligados ao
// controlador protegido. Não confundir sucesso HTTP com prova de auditoria.
import {randomBytes} from "node:crypto";
import {e2eScope as s,resources} from "./permanent-e2e-contract.mjs";
const origin="https://"+s.alias,base=origin+"/api/private/operations/";
const uuid=v=>typeof v==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
const need=v=>{if(!v)throw Error("REJECTED")};
const singular={companies:"company",drivers:"driver",vehicles:"vehicle",loads:"load",freights:"freight"};
const events=r=>[singular[r]+".created",singular[r]+".updated",...(["drivers","vehicles"].includes(r)?[singular[r]+".documents_checked"]:[]),singular[r]+(r==="freights"?".cancelled":".archived")].sort();
export function verifyFixtureAudit(rows,ids,owner,start,end){
 need(Array.isArray(rows)&&rows.length===17&&typeof owner==="string"&&owner.length>0&&Number.isFinite(start)&&Number.isFinite(end)&&start<=end);
 need(resources.every(r=>uuid(ids[r]))&&new Set(Object.values(ids)).size===5);
 const used=new Set();
 const auditId=v=>typeof v==="string"&&/^[1-9][0-9]{0,18}$/.test(v)&&BigInt(v)<=9223372036854775807n;
 for(const r of resources){
  const matching=rows.filter(v=>v.entity_id===ids[r]);
  need(JSON.stringify(matching.map(v=>v.event_type).sort())===JSON.stringify(events(r)));
  for(const row of matching){
   need(auditId(row.id)&&!used.has(row.id)&&row.actor_subject===owner&&Number.isFinite(Date.parse(row.occurred_at))&&Date.parse(row.occurred_at)>=start&&Date.parse(row.occurred_at)<=end);
   used.add(row.id);
  }
 }
 need(used.size===rows.length);
 return Object.freeze({result:"PASS_FIXTURE_AUDIT_CONTRACT_ONLY",operationalAdmission:"NOT_ATTESTED"});
}
export async function exercisePermanentCrud(context,{guard,journal,auditRead,owner,runId,attempt,clock=Date.now,getToken,ensureContext=async()=>context}){
 const ids={},archived=new Set(),pending=new Set();
 let failed=false;
 const result={};
 try{
  need([guard,journal,auditRead,getToken,ensureContext].every(v=>typeof v==="function")&&Number.isSafeInteger(runId)&&runId>0&&Number.isSafeInteger(attempt)&&attempt>0&&typeof owner==="string"&&owner.length>0);
  const start=clock();need(Number.isFinite(start));
  const label="PEOS E2E "+runId+"-"+attempt+"-"+randomBytes(8).toString("hex");
  const plate=()=>{const b=randomBytes(6);return [0,1,2].map(i=>String.fromCharCode(65+b[i]%26)).join("")+(b[3]%10)+String.fromCharCode(65+b[4]%26)+String(b[5]%100).padStart(2,"0")};
  const plates=[plate(),plate()];need(plates[0]!==plates[1]);
  const pickup=new Date(start+3600000).toISOString(),due=new Date(start+18000000).toISOString();
  const request=async(r,method,id,body,status,action)=>{
   need(resources.includes(r)&&(!id||uuid(id))&&(!action||action==="documents"&&["drivers","vehicles"].includes(r)));
   await guard();
   // A renovação é exclusivamente anterior à requisição. Respostas 401 ou
   // falhas de transporte após envio não permitem repetir uma mutação.
   const active=await ensureContext();need(active&&typeof active.request?.fetch==="function");
   await guard();
   const token=await getToken();need(typeof token==="string"&&token.length>0&&token.length<=8192&&!/\s|[\u0000-\u001f\u007f]/.test(token));
   await guard();
   const url=base+r+(id?"/"+id:"")+(action?"/"+action:"");
   const response=await active.request.fetch(url,{method,headers:{"x-vercel-trusted-oidc-idp-token":token,...(method!=="GET"?{Origin:origin}:{})},maxRedirects:0,maxRetries:0,timeout:15000,failOnStatusCode:false,...(body!==undefined?{data:body}:{})});
   try{
    need(response.url()===url&&response.status()===status);
    const raw=await response.body();need(raw.length<=65536);
    const data=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(raw)).data;
    need(data&&typeof data==="object"&&!Array.isArray(data)&&uuid(data.id)&&(!id||data.id===id));
    return data;
   }finally{await response.dispose()}
  };
  const record=async(r,create,update,check,documents=false)=>{
   // Persist intent before creating: response loss is ambiguous; never retry
   // POST or delete by search match. Recovery must reconcile the intent.
   await journal({phase:"CREATE_INTENT",resource:r,label,fixture: create});
   pending.add(r);
   const c=await request(r,"POST",null,create,201);
   need(!Object.values(ids).includes(c.id));
   await journal({phase:"CREATED",resource:r,id:c.id,label});
   ids[r]=c.id;pending.delete(r);
   await request(r,"GET",c.id,undefined,200);
   if(documents)await request(r,"POST",c.id,{},200,"documents");
   await request(r,"PUT",c.id,update,200);
   const actual=await request(r,"GET",c.id,undefined,200);
   need(Object.entries(check).every(([k,v])=>String(actual[k])===String(v)));
   if(documents)need(Number.isFinite(Date.parse(actual.documents_checked_at)));
   result[r]={create:201,read:200,update:200};
  };
  const cleanup=async()=>{
   // Uma criação ambígua pode depender de qualquer fixture ancestral.
   // Não modificar a cadeia até reconciliação por custódia independente.
   need(pending.size===0);
   for(const r of [...resources].reverse()){
    if(!ids[r]||archived.has(r))continue;
    try{
     await request(r,"DELETE",ids[r],undefined,200);
     await journal({phase:"ARCHIVED_OR_CANCELLED",resource:r,id:ids[r],label});
     archived.add(r);result[r]={...result[r],archiveOrCancel:200};
    }catch{throw Error("HOLD_FIXTURE_CLEANUP_RECONCILIATION")}
   }
   need(archived.size===Object.keys(ids).length);
  };
  try{
   await record("companies",{name:label,city:"Santos",uf:"SP"},{name:label+" updated",city:"Santos",uf:"SP"},{name:label+" updated"});
   await record("drivers",{name:label+" driver"},{name:label+" driver updated",availability:"available"},{name:label+" driver updated",availability:"available"},true);
   const v={driver_id:ids.drivers,kind:"truck",capacity_kg:18000,plate:plates[0]},vu={...v,capacity_kg:20000,plate:plates[1]};
   await record("vehicles",v,vu,{plate:vu.plate,capacity_kg:20000},true);
   const l={company_id:ids.companies,origin:"Santos/SP",destination:"São Paulo/SP",cargo:label+" cargo",weight_kg:12000,vehicle_kind:"truck",pickup_at:pickup,delivery_due_at:due},lu={...l,cargo:label+" cargo updated",weight_kg:11000};
   await record("loads",l,lu,{cargo:lu.cargo,weight_kg:11000});
   const f={driver_id:ids.drivers,vehicle_id:ids.vehicles,freight_cents:125000,commission_cents:12500,commission_payer:"contractor"},fu={...f,freight_cents:135000,commission_cents:15000};
   await record("freights",{load_id:ids.loads,...f},fu,{freight_cents:135000,commission_cents:15000});
  }catch{failed=true}
  finally{try{await cleanup()}catch{failed=true}}
  need(!failed&&resources.every(r=>archived.has(r)));
  const freight=await request("freights","GET",ids.freights,undefined,200);need(freight.status==="cancelled");
  await guard();
  const rows=await auditRead(Object.freeze({...ids}));
  verifyFixtureAudit(rows,ids,owner,start,clock());
  for(const r of resources)result[r].audit="PASS";
  return Object.freeze({result:"PASS_PERMANENT_CRUD_COMPONENT_ONLY",resources:result,fixtureCleanup:"PASS",operationalAdmission:"NOT_ATTESTED",liveExecutionAuthorized:false});
 }catch{throw Error("HOLD_PERMANENT_CRUD_OR_CLEANUP")}
}

// Liga o CRUD sequencial ao componente de renovação. O controlador é dono
// do ciclo de vida da sessão e deve garantir logout/close em finally.
export async function exerciseRenewablePermanentCrud(session,options){
 if(typeof session?.ensure!=="function"||typeof session?.close!=="function")throw Error("HOLD_PERMANENT_CRUD_OR_CLEANUP");
 return exercisePermanentCrud(null,{...options,ensureContext:()=>session.ensure()});
}
