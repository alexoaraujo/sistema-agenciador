import test from 'node:test';
import assert from 'node:assert/strict';
import {ownerAccess,commissionCents,eligible,transition} from '../src/domain.mjs';
test('identity fail closed',()=>{
 assert.equal(ownerAccess(null,'auth0|owner'),401);
 assert.equal(ownerAccess({user:{sub:'auth0|other'}},'auth0|owner'),403);
 assert.equal(ownerAccess({user:{sub:'auth0|owner'}},''),503);
 assert.equal(ownerAccess({user:{sub:'auth0|owner'}},'auth0|owner'),200);
});
test('integer money and rounding',()=>{
 assert.equal(commissionCents({mode:'percentual',freightCents:850000,weightKg:30000,rate:500}),42500);
 assert.equal(commissionCents({mode:'tonelada',freightCents:0,weightKg:1550,rate:1500}),2325);
 assert.equal(commissionCents({mode:'fixo',freightCents:0,weightKg:0,rate:30000}),30000);
 assert.throws(()=>commissionCents({mode:'percentual',freightCents:100,weightKg:1,rate:10001}));
 assert.throws(()=>commissionCents({mode:'fixo',freightCents:0,weightKg:0,rate:-1}));
});
test('vehicle eligibility',()=>{
 const l={vehicleType:'carreta',weightKg:18000},v={type:'carreta',capacityKg:28000,driverId:'d',documentsValid:true},d={id:'d',available:true,documentsValid:true};
 assert.equal(eligible(l,v,d),true);
 assert.equal(eligible({...l,weightKg:30000},v,d),false);
 assert.equal(eligible(l,v,{...d,documentsValid:false}),false);
 assert.equal(eligible(l,v,{...d,id:'other'}),false);
});
test('workflow rejects skips and unverified confirmation',()=>{
 assert.throws(()=>transition('disponivel','entregue'));
 assert.throws(()=>transition('negociacao','confirmado'));
 assert.equal(transition('negociacao','confirmado',{assigned:true,checked:true}),'confirmado');
 assert.throws(()=>transition('entregue','encerrado',{commission:500,received:100}));
 assert.equal(transition('entregue','encerrado',{commission:500,received:500}),'encerrado');
 assert.throws(()=>transition('coleta','cancelado',{commission:500,received:100}));
 assert.throws(()=>transition('constructor','encerrado'));
});
