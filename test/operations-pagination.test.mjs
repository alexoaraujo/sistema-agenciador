import test from "node:test";
import assert from "node:assert/strict";
import {pageQuery,splitPage,PAGE_SIZE} from "../app/operacoes/pagination.mjs";
const id=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const records=n=>Array.from({length:n},(_,i)=>({id:id(i+1),name:"sintético"}));
test("primeira página e cursor preservam filtro literal e não usam OFFSET",()=>{
 const q="Santos%' OR 1=1 --";
 const first=new URLSearchParams(pageQuery(q,null));
 assert.equal(first.get("limit"),"26");assert.equal(first.get("q"),q);assert.equal(first.has("after"),false);assert.equal(first.has("offset"),false);
 const next=new URLSearchParams(pageQuery(q,id(25)));
 assert.equal(next.get("after"),id(25));assert.equal(next.get("q"),q);assert.equal(next.has("offset"),false);
 assert.throws(()=>pageQuery("","inválido"),/Cursor inválido/);
});
test("registro adicional não é exibido nem utilizado como cursor",()=>{
 const all=records(26),page=splitPage(all);
 assert.equal(PAGE_SIZE,25);assert.equal(page.rows.length,25);assert.equal(page.hasNext,true);
 assert.equal(page.rows.at(-1).id,id(25));
 assert.equal(splitPage(records(25)).hasNext,false);assert.equal(splitPage(records(0)).hasNext,false);
});
test("resposta inválida, duplicada ou fora de ordem falha de modo fechado",()=>{
 for(const bad of [null,{},records(27),[{id:"bad"}],[{id:id(2)},{id:id(1)}],[{id:id(1)},{id:id(1)}]])assert.throws(()=>splitPage(bad),/inválida/);
});


test("página posterior rejeita IDs iguais ou anteriores ao cursor",()=>{
 const after=id(25);
 assert.deepEqual(splitPage([{id:id(26)}],after),{rows:[{id:id(26)}],hasNext:false});
 assert.deepEqual(splitPage([],after),{rows:[],hasNext:false});
 assert.throws(()=>splitPage([{id:id(25)}],after),/Limite do cursor inválido/);
 assert.throws(()=>splitPage([{id:id(24)},{id:id(26)}],after),/Limite do cursor inválido/);
 assert.throws(()=>splitPage([],"invalid"),/Limite do cursor inválido/);
});
