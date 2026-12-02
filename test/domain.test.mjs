import test from 'node:test';
import assert from 'node:assert/strict';
import {assertOwner,commissionCents,advanceFreight,confirmationEligible} from '../src/domain.mjs';
const f={status:'available',loadId:'synthetic-load',driverId:'synthetic-driver',vehicleId:'synthetic-vehicle',commissionCents:42500,receivedCents:0};
const ok={at:'2026-01-02T00:00:00Z',load:{id:'synthetic-load',vehicleKind:'truck',weightKg:18000},driver:{id:'synthetic-driver',availability:'available',archivedAt:null,documentsCheckedAt:'2026-01-01T00:00:00Z'},vehicle:{id:'synthetic-vehicle',driverId:'synthetic-driver',kind:'truck',plate:'ABC1D23',capacityKg:28000,archivedAt:null,documentsCheckedAt:'2026-01-01T00:00:00Z'}};
test('exact owner and issuer only',()=>{const c={issuer:'https://example.invalid/',subject:'owner'};assert.doesNotThrow(()=>assertOwner({iss:c.issuer,sub:'owner'},c));for(const s of [null,{iss:c.issuer,sub:'other'},{iss:'bad',sub:'owner'}])assert.throws(()=>assertOwner(s,c),/ACCESS_DENIED/);assert.throws(()=>assertOwner({},{}),/ACCESS_DENIED/)});
test('integer cent commission modes',()=>{const p={freightCents:850000,weightKg:30000};assert.equal(commissionCents({...p,mode:'basis_points',rate:500}),42500);assert.equal(commissionCents({...p,mode:'per_tonne',rate:1500}),45000);assert.equal(commissionCents({...p,mode:'fixed',rate:30000}),30000);assert.equal(commissionCents({...p,freightCents:1,mode:'basis_points',rate:5000}),1);assert.throws(()=>commissionCents({...p,freightCents:100,mode:'fixed',rate:101}),/COMMISSION_EXCEEDS_FREIGHT/)});
test('invalid monetary inputs',()=>{for(const rate of [-1,0.5,Infinity,10001])assert.throws(()=>commissionCents({freightCents:100,weightKg:1,mode:'basis_points',rate}));assert.throws(()=>commissionCents({freightCents:1,weightKg:Number.MAX_SAFE_INTEGER,mode:'per_tonne',rate:Number.MAX_SAFE_INTEGER}))});
test('confirmation is fail closed',()=>{assert.throws(()=>advanceFreight(f,'confirmed'),/CONFIRMATION_BLOCKED/);assert.equal(advanceFreight(f,'confirmed',ok).status,'confirmed');assert.equal(f.status,'available')});
test('cannot skip transit or close unpaid',()=>{assert.throws(()=>advanceFreight(f,'delivered'),/INVALID_TRANSITION/);assert.throws(()=>advanceFreight({...f,status:'delivered'},'closed'),/COMMISSION_PENDING/);assert.equal(advanceFreight({...f,status:'delivered',receivedCents:42500},'closed').status,'closed')});
test('delivery requires structured reference and SHA-256 evidence',()=>{
  assert.throws(()=>advanceFreight({...f,status:'in_transit'},'delivered'),/DELIVERY_BLOCKED/);
  assert.throws(()=>advanceFreight({...f,status:'in_transit'},'delivered',{deliveryVerified:true}),/DELIVERY_BLOCKED/);
  const evidence={reference:'b2://delivery/proof-1',sha256:'a'.repeat(64)};
  const delivered=advanceFreight({...f,status:'in_transit'},'delivered',{deliveryEvidence:evidence});
  assert.equal(delivered.status,'delivered');
  assert.deepEqual(delivered.deliveryEvidence,{reference:evidence.reference,sha256:evidence.sha256});
  assert.throws(()=>advanceFreight({...f,status:'in_transit'},'delivered',{deliveryEvidence:{reference:'proof',sha256:'invalid'}}),/DELIVERY_BLOCKED/);
  assert.throws(()=>advanceFreight({...f,receivedCents:1},'cancelled'),/REVERSAL_REQUIRED/);
});
test('cancellation is limited to pre-confirmation statuses',()=>{
  assert.equal(advanceFreight({...f,status:'available'},'cancelled').status,'cancelled');
  assert.equal(advanceFreight({...f,status:'negotiating'},'cancelled').status,'cancelled');
  for(const status of ['confirmed','collecting','in_transit','delivered']) {
    assert.throws(()=>advanceFreight({...f,status},'cancelled'),/INVALID_TRANSITION/);
  }
});
test('overpayment and prototype keys rejected',()=>{assert.throws(()=>advanceFreight({...f,receivedCents:42501},'confirmed',ok),/OVERPAYMENT/);assert.throws(()=>advanceFreight({...f,status:'constructor'},'confirmed',ok),/INVALID_TRANSITION/)});

test('eligibility requires actual records, valid plate, documents, driver and capacity',()=>{
  assert.equal(confirmationEligible(ok),true);
  for(const context of [
    {...ok,load:{...ok.load,weightKg:28001}},
    {...ok,load:{...ok.load,weightKg:0}},
    {...ok,load:{...ok.load,vehicleKind:'other'}},
    {...ok,vehicle:{...ok.vehicle,driverId:'other'}},
    {...ok,vehicle:{...ok.vehicle,plate:'invalid'}},
    {...ok,vehicle:{...ok.vehicle,documentsCheckedAt:null}},
    {...ok,vehicle:{...ok.vehicle,archivedAt:ok.at}},
    {...ok,driver:{...ok.driver,availability:'busy'}},
    {...ok,driver:{...ok.driver,documentsCheckedAt:'2027-01-01T00:00:00Z'}},
    {...ok,driver:{...ok.driver,archivedAt:ok.at}},
    {...ok,at:'invalid'}
  ]) assert.equal(confirmationEligible(context),false);
  assert.throws(()=>advanceFreight({...f,loadId:'other'},'confirmed',ok),/CONFIRMATION_BLOCKED/);
  assert.throws(()=>advanceFreight(f,'confirmed',{documentsVerified:true,vehicleCompatible:true,driverAvailable:true}),/CONFIRMATION_BLOCKED/);
});
