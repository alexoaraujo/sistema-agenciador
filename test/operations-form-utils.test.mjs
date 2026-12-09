import test from 'node:test';
import assert from 'node:assert/strict';
import {formatCell, formPayload, localDate} from '../app/operacoes/form-utils.mjs';

const labels = {available: 'Disponível', closed: 'Encerrado', constructor: 'Não é um estado'};
const field = (key, kind, optional = false) => ({key, label: key, kind, optional});

test('only status fields translate values; user text remains literal', () => {
  assert.equal(formatCell('status', 'available', labels), 'Disponível');
  assert.equal(formatCell('name', 'available', labels), 'available');
  assert.equal(formatCell('cargo', 'closed', labels), 'closed');
  assert.equal(formatCell('name', 'constructor', labels), 'constructor');
  assert.equal(formatCell('status', 'toString', labels), 'toString');
  assert.equal(formatCell('name', null, labels), '—');
});

test('currency formatting does not round large integer strings', () => {
  assert.equal(formatCell('freight_cents', '0', labels), 'R$ 0,00');
  assert.equal(formatCell('commission_cents', '5', labels), 'R$ 0,05');
  assert.equal(formatCell('freight_cents', '9007199254740993', labels), 'R$ 90.071.992.547.409,93');
});

test('payload trims text, clears optional fields and rejects blank required values', () => {
  const fields = [field('name'), field('driver_id', 'ref', true)];
  assert.deepEqual(formPayload(fields, {name: ' Empresa ', driver_id: '  '}), {name: 'Empresa', driver_id: null});
  assert.throws(() => formPayload(fields, {name: '  '}), /Preencha/);
});

test('numeric bounds match the operational HTTP contract', () => {
  const fields = [field('capacity_kg', 'number')];
  assert.deepEqual(formPayload(fields, {capacity_kg: '2147483647'}), {capacity_kg: 2147483647});
  for (const capacity_kg of ['0', '-1', '1.5', '1e3', '2147483648', '9007199254740992']) {
    assert.throws(() => formPayload(fields, {capacity_kg}), /inteiro válido/);
  }
  const money = [field('freight_cents', 'number'), field('commission_cents', 'number')];
  assert.deepEqual(formPayload(money, {freight_cents: '0', commission_cents: '0'}), {freight_cents: 0, commission_cents: 0});
  assert.throws(() => formPayload(money, {freight_cents: '99', commission_cents: '100'}), /comissão/);
});

test('driver and vehicle references must be selected together', () => {
  const fields = [field('driver_id', 'ref', true), field('vehicle_id', 'ref', true)];
  assert.deepEqual(formPayload(fields, {driver_id: '', vehicle_id: ''}), {driver_id: null, vehicle_id: null});
  assert.deepEqual(formPayload(fields, {driver_id: 'driver-1', vehicle_id: 'vehicle-1'}), {driver_id: 'driver-1', vehicle_id: 'vehicle-1'});
  assert.throws(() => formPayload(fields, {driver_id: 'driver-1', vehicle_id: ''}), /em conjunto/);
  assert.throws(() => formPayload(fields, {driver_id: '', vehicle_id: 'vehicle-1'}), /em conjunto/);
});

test('delivery deadline cannot precede pickup', () => {
  const fields = [field('pickup_at', 'date'), field('delivery_due_at', 'date', true)];
  assert.throws(() => formPayload(fields, {pickup_at: '2026-12-09T10:00', delivery_due_at: '2026-12-08T10:00'}), /anteceder/);
  assert.doesNotThrow(() => formPayload(fields, {pickup_at: '2026-12-09T10:00', delivery_due_at: '2026-12-09T10:00'}));
});

test('local dates round-trip and impossible dates are rejected', () => {
  const fields = [field('pickup_at', 'date'), field('delivery_due_at', 'date', true)];
  const pickup_at = '2026-12-08T10:30';
  const data = formPayload(fields, {pickup_at});
  assert.equal(data.pickup_at, new Date(pickup_at).toISOString());
  assert.equal(localDate(data.pickup_at), pickup_at);
  assert.equal(data.delivery_due_at, null);
  for (const value of ['invalid', '2026-02-30T10:30', '2026-12-08T25:00']) {
    assert.throws(() => formPayload(fields, {pickup_at: value}), /data válida/);
  }
});
