import test from 'node:test';
import assert from 'node:assert/strict';
import {operation, guardedQuery, handleOperational} from '../lib/operational-http.mjs';

const companyId = '123e4567-e89b-12d3-a456-426614174000';
const loadBody = (pickup_at, delivery_due_at = null) => ({
  company_id: companyId,
  origin: 'Santos/SP',
  destination: 'Campinas/SP',
  cargo: 'carga sintética',
  weight_kg: 1000,
  vehicle_kind: 'truck',
  pickup_at,
  delivery_due_at
});
const jsonRequest = (url, body, headers = {}) => new Request(url, {
  method: 'POST',
  headers: {'content-type': 'application/json', ...headers},
  body: JSON.stringify(body)
});

test('HTTP boundary accepts valid UTC and offset timestamps', async () => {
  const utc = await operation(jsonRequest('https://app.invalid/loads', loadBody('2026-02-28T10:30:00Z')), ['loads']);
  assert.equal(utc.status, 201);
  assert.equal(utc.values[6], '2026-02-28T10:30:00Z');
  const offset = await operation(jsonRequest('https://app.invalid/loads', loadBody('2026-02-28T10:30:00.123-03:00')), ['loads']);
  assert.equal(offset.values[6], '2026-02-28T10:30:00.123-03:00');
});

test('HTTP boundary rejects normalized impossible calendar dates and invalid clock/offset values', async () => {
  for (const value of [
    '2026-02-30T10:30:00Z',
    '2026-04-31T10:30:00Z',
    '2026-13-01T10:30:00Z',
    '2026-01-01T24:00:00Z',
    '2026-01-01T10:60:00Z',
    '2026-01-01T10:30:60Z',
    '2026-01-01T10:30:00+01:99',
    '2026-01-01T10:30:00+16:00',
    '2026-01-01T10:30:00',
    '0000-01-01T10:30:00Z'
  ]) {
    await assert.rejects(operation(jsonRequest('https://app.invalid/loads', loadBody(value)), ['loads']), /invalid request/);
  }
});

test('HTTP boundary rejects delivery before pickup', async () => {
  await assert.rejects(operation(jsonRequest('https://app.invalid/loads',
    loadBody('2026-12-09T10:00:00Z', '2026-12-08T10:00:00Z')), ['loads']), /invalid request/);
});

test('HTTP boundary rejects unsafe commission and mismatched freight references', async () => {
  const body = {
    load_id: companyId, driver_id: null, vehicle_id: null,
    freight_cents: 99, commission_cents: 100, commission_payer: 'contractor'
  };
  await assert.rejects(operation(jsonRequest('https://app.invalid/freights', body), ['freights']), /invalid request/);
  const mismatch = {...body, commission_cents: 50, driver_id: companyId};
  await assert.rejects(operation(jsonRequest('https://app.invalid/freights', mismatch), ['freights']), /invalid request/);
});

test('HTTP boundary rejects non-JSON, unknown keys, arrays and unsafe integer values', async () => {
  await assert.rejects(operation(new Request('https://app.invalid/companies', {
    method: 'POST', headers: {'content-type': 'text/plain'}, body: '{}'
  }), ['companies']), /invalid request/);
  await assert.rejects(operation(jsonRequest('https://app.invalid/companies',
    {name: 'Empresa', city: 'Santos', uf: 'SP', extra: true}), ['companies']), /invalid request/);
  await assert.rejects(operation(jsonRequest('https://app.invalid/companies', []), ['companies']), /invalid request/);
});

test('HTTP boundary parameterizes pagination and rejects duplicate or unknown query keys', async () => {
  const valid = await operation(new Request('https://app.invalid/companies?limit=25&offset=50'), ['companies']);
  assert.deepEqual(valid.values, [25, 50]);
  assert.match(valid.select, /LIMIT \$1::integer OFFSET \$2::integer/);
  for (const url of [
    'https://app.invalid/companies?limit=25&limit=50',
    'https://app.invalid/companies?offset=0&offset=1',
    'https://app.invalid/companies?sort=name',
    'https://app.invalid/companies?limit=101',
    'https://app.invalid/companies?offset=1000001',
    'https://app.invalid/companies?limit=1%20OR%201=1'
  ]) await assert.rejects(operation(new Request(url), ['companies']), /invalid request/);
});

test('HTTP boundary rejects unknown resources, malformed IDs and unsupported methods', async () => {
  await assert.rejects(operation(new Request('https://app.invalid/nope'), ['nope']), /invalid request/);
  await assert.rejects(operation(new Request('https://app.invalid/companies/not-a-uuid'), ['companies', 'not-a-uuid']), /invalid request/);
  await assert.rejects(operation(new Request('https://app.invalid/companies', {method: 'PATCH'}), ['companies']), /invalid request/);
});

test('guarded SQL retains materialized fail-closed gate and bound values', async () => {
  const op = await operation(new Request('https://app.invalid/companies?limit=10'), ['companies']);
  const sql = guardedQuery(op);
  assert.match(sql, /WITH guard AS MATERIALIZED/);
  assert.match(sql, /CASE WHEN restricted AND schema_ready AND allowed THEN/);
  assert.deepEqual(op.values, [10, 0]);
});

test('HTTP handler denies before database access and never leaks internal errors', async () => {
  let calls = 0;
  const deps = {
    authorize: async () => ({status: 401, origin: 'https://app.invalid'}),
    enabled: () => {calls++; return true;},
    execute: async () => {calls++; return {ready: true, allowed: true, payload: {ok: true}};}
  };
  const unauthorized = await handleOperational(new Request('https://app.invalid/companies'), ['companies'], deps);
  assert.equal(unauthorized.status, 401);
  assert.equal(calls, 0);

  const disabled = await handleOperational(new Request('https://app.invalid/companies'), ['companies'], {
    ...deps, authorize: async () => ({status: 200, origin: 'https://app.invalid'}), enabled: () => false
  });
  assert.equal(disabled.status, 503);

  const crossOrigin = await handleOperational(new Request('https://app.invalid/companies', {
    method: 'POST', headers: {'origin': 'https://attacker.invalid', 'content-type': 'application/json'}, body: '{}'
  }), ['companies'], {...deps, authorize: async () => ({status: 200, origin: 'https://app.invalid'})});
  assert.equal(crossOrigin.status, 403);

  const unavailable = await handleOperational(new Request('https://app.invalid/companies'), ['companies'], {
    ...deps, authorize: async () => ({status: 200, origin: 'https://app.invalid'}),
    enabled: () => true, execute: async () => {throw new Error('secret database details');}
  });
  assert.equal(unavailable.status, 503);
  assert.deepEqual(await unavailable.json(), {error: 'unavailable'});
});

test('HTTP boundary caps request bodies and requires bodyless DELETE', async () => {
  const oversized = jsonRequest('https://app.invalid/companies',
    {name: 'Empresa', city: 'Santos', uf: 'SP'}, {'content-length': '16385'});
  await assert.rejects(operation(oversized, ['companies']), /invalid request/);

  const validDelete = await operation(new Request('https://app.invalid/companies/' + companyId, {
    method: 'DELETE'
  }), ['companies', companyId]);
  assert.equal(validDelete.status, 200);
  assert.deepEqual(validDelete.values, [companyId]);

  const invalidDelete = new Request('https://app.invalid/companies/' + companyId, {
    method: 'DELETE',
    headers: {'content-length': '2'},
    body: '{}'
  });
  await assert.rejects(operation(invalidDelete, ['companies', companyId]), /invalid request/);
});

test('GET search is parameterized and covers all five operational modules', async () => {
  const query = "Santos%' OR 1=1 --";
  const resources = [
    ['companies', 'name'],
    ['drivers', 'availability'],
    ['vehicles', 'plate'],
    ['loads', 'cargo'],
    ['freights', 'status']
  ];
  for (const [resource, searchableColumn] of resources) {
    const url = 'https://app.invalid/' + resource + '?limit=10&offset=20&q=' + encodeURIComponent(query);
    const result = await operation(new Request(url), [resource]);
    assert.deepEqual(result.values, [10, 20, query]);
    assert.match(result.select, /strpos\(lower\(coalesce/);
    assert.match(result.select, /\$3::text/);
    assert.ok(result.select.includes(searchableColumn));
    assert.ok(!result.select.includes(query));
  }
  const empty = await operation(new Request('https://app.invalid/companies?limit=25&offset=0&q='), ['companies']);
  assert.deepEqual(empty.values, [25, 0]);
  assert.doesNotMatch(empty.select, /strpos\(/);
});

test('GET search rejects duplicate, oversized, untrimmed and control-character queries', async () => {
  for (const url of [
    'https://app.invalid/companies?q=one&q=two',
    'https://app.invalid/companies?q=' + 'x'.repeat(101),
    'https://app.invalid/companies?q=%20leading',
    'https://app.invalid/companies?q=trailing%20',
    'https://app.invalid/companies?q=bad%0Aquery'
  ]) await assert.rejects(operation(new Request(url), ['companies']), /invalid request/);
});


test('cursor opcional preserva busca literal e parâmetros nos cinco módulos', async () => {
  for (const resource of ['companies','drivers','vehicles','loads','freights']) {
    const q = "Santos%' OR 1=1 --";
    const params = new URLSearchParams({limit:'10',after:companyId,q});
    const op = await operation(new Request('https://app.invalid/'+resource+'?'+params),[resource]);
    assert.deepEqual(op.values,[10,companyId,q]);
    assert.match(op.select,/id>\$2::uuid AND \(/);
    assert.match(op.select,/\$3::text/);
    assert.match(op.select,/ORDER BY id LIMIT \$1::integer/);
    assert.doesNotMatch(op.select,/OFFSET/);
    assert.ok(!op.select.includes(q));
    assert.match(guardedQuery(op),/CASE WHEN restricted AND schema_ready AND allowed THEN/);
  }
  const op=await operation(new Request('https://app.invalid/companies?after='+companyId),['companies']);
  assert.deepEqual(op.values,[50,companyId]);
  assert.doesNotMatch(op.select,/\$3/);
});
test('cursor rejeita UUID inválido, duplicidade e combinação com offset', async () => {
  for (const query of ['after=','after=invalid','after='+companyId+'&after='+companyId,'after='+companyId+'&offset=0','after='+companyId+'&offset=1','after='+companyId+'&limit=101']) {
    await assert.rejects(operation(new Request('https://app.invalid/companies?'+query),['companies']),/invalid request/);
  }
  await assert.rejects(operation(new Request('https://app.invalid/companies/'+companyId+'?after='+companyId),['companies',companyId]),/invalid request/);
});
