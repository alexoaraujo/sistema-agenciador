import test from 'node:test';
import assert from 'node:assert/strict';
import {operation, guardedQuery, handleOperational} from '../lib/operational-http.mjs';

const id = '123e4567-e89b-12d3-a456-426614174000';
const origin = 'https://app.invalid';
const at = '2026-12-01T12:00:00Z';
const payload = {amount_cents: 200, reference: 'synthetic-1', received_at: at};
const req = (method, path, data) => new Request(origin + '/' + path, {
  method, headers: {'origin': origin, 'content-type': 'application/json'},
  ...(data === undefined ? {} : {body: JSON.stringify(data)})
});

test('financial summary reads only existing RLS-protected freight fields', async () => {
  const op = await operation(req('GET', 'freights/' + id + '/commission'), ['freights', id, 'commission']);
  assert.equal(op.status, 200);
  assert.deepEqual(op.values, [id]);
  assert.match(op.select, /FROM agency\.freights WHERE id=\$1::uuid/);
  assert.match(op.select, /\(commission_cents-received_cents\)::text/);
  assert.doesNotMatch(op.select, /commission_ledger|commission_receipts|commission_reversals/);
});

test('financial writes bind every value and return the event UUID from existing SQL routines', async () => {
  const receipt = await operation(req('POST', 'freights/' + id + '/receipts', payload), ['freights', id, 'receipts']);
  assert.equal(receipt.status, 201);
  assert.deepEqual(receipt.values, [id, 200, payload.reference, at]);
  assert.match(receipt.select, /agency\.record_commission_receipt\(\$1::uuid,\$2::bigint,\$3::text,\$4::timestamptz\)/);
  assert.match(guardedQuery(receipt), /CASE WHEN restricted AND schema_ready AND allowed THEN/);
  const reversal = await operation(req('POST', 'receipts/' + id + '/reversal', {reference: 'reversal-1', reversed_at: at}), ['receipts', id, 'reversal']);
  assert.equal(reversal.status, 201);
  assert.deepEqual(reversal.values, [id, 'reversal-1', at]);
  assert.match(reversal.select, /agency\.reverse_commission_receipt\(\$1::uuid,\$2::text,\$3::timestamptz\)/);
});

test('financial contracts reject invalid amounts, dates, unknown fields and methods', async () => {
  const path = 'freights/' + id + '/receipts';
  const segments = ['freights', id, 'receipts'];
  for (const data of [
    {...payload, amount_cents: 0},
    {...payload, amount_cents: -1},
    {...payload, amount_cents: 0.5},
    {...payload, amount_cents: Number.MAX_SAFE_INTEGER + 1},
    {...payload, amount_cents: '200'},
    {...payload, received_at: '2026-02-30T12:00:00Z'},
    {...payload, reference: ' padded '},
    {...payload, received_cents: 200}
  ]) await assert.rejects(operation(req('POST', path, data), segments), /invalid request/);
  await assert.rejects(operation(req('GET', path), segments), /invalid request/);
  await assert.rejects(operation(req('POST', path + '?q=x', payload), segments), /invalid request/);
  await assert.rejects(operation(req('POST', 'receipts/' + id + '/reversal', {reference:'x', reversed_at:at, amount_cents:10}), ['receipts',id,'reversal']), /invalid request/);
  await assert.rejects(operation(req('GET', 'receipts/' + id), ['receipts',id]), /invalid request/);
});

test('financial requests remain protected by owner, origin and database gates', async () => {
  const path = 'freights/' + id + '/receipts';
  let calls = 0;
  const deps = {
    authorize: async () => ({status:200, issuer:'https://synthetic.invalid/', subject:'fixture-owner', origin}),
    enabled: () => true,
    execute: async () => {calls++; return {ready:true, allowed:true, payload:{id}};}
  };
  for (const status of [401,403,503]) {
    const denied = await handleOperational(req('POST',path,payload), ['freights',id,'receipts'], {...deps, authorize:async()=>({status})});
    assert.equal(denied.status,status);
  }
  const foreign = new Request(origin+'/'+path,{method:'POST',headers:{origin:'https://other.invalid','content-type':'application/json'},body:JSON.stringify(payload)});
  assert.equal((await handleOperational(foreign,['freights',id,'receipts'],deps)).status,403);
  assert.equal(calls,0);
  const disabled=await handleOperational(req('POST',path,payload),['freights',id,'receipts'],{...deps,enabled:()=>false});
  assert.equal(disabled.status,503);
  assert.equal(calls,0);
  for (const [ready,allowed,status] of [[false,true,503],[true,false,403]]) {
    const response=await handleOperational(req('POST',path,payload),['freights',id,'receipts'],{...deps,execute:async()=>({ready,allowed,payload:null})});
    assert.equal(response.status,status);
  }
  const conflict=await handleOperational(req('POST',path,payload),['freights',id,'receipts'],{...deps,execute:async()=>{throw Object.assign(new Error('internal ledger details'),{code:'P0001'});}});
  assert.equal(conflict.status,409);
  assert.deepEqual(await conflict.json(),{error:'conflict'});
  const ok=await handleOperational(req('POST',path,payload),['freights',id,'receipts'],deps);
  assert.equal(ok.status,201);
  assert.deepEqual(await ok.json(),{data:{id}});
  assert.equal(calls,1);
});
