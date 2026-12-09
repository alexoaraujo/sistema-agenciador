const enumFields = new Set(['availability', 'status', 'commission_payer']);
const integerFields = new Set(['capacity_kg', 'weight_kg']);

/** @param {string} key @param {unknown} value @param {Record<string, string>} labels */
export function formatCell(key, value, labels) {
  if (value == null) return '—';
  const text = String(value);
  if (key.endsWith('_cents') && /^\d+$/.test(text)) {
    const digits = text.padStart(3, '0');
    return 'R$ ' + digits.slice(0, -2).replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ',' + digits.slice(-2);
  }
  if (key.endsWith('_at')) {
    const date = new Date(text);
    if (Number.isFinite(date.valueOf())) return date.toLocaleString('pt-BR');
  }
  return enumFields.has(key) && Object.hasOwn(labels, text) ? labels[text] : text;
}

/** @param {unknown} value */
export function localDate(value) {
  if (!value) return '';
  const date = new Date(String(value));
  if (!Number.isFinite(date.valueOf())) return '';
  return new Date(date.valueOf() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

/** @param {ReadonlyArray<{key: string, label: string, kind?: string, optional?: boolean}>} fields
 * @param {Record<string, string>} form */
export function formPayload(fields, form) {
  const payload = Object.fromEntries(fields.map(field => {
    const value = (form[field.key] ?? '').trim();
    if (!value) {
      if (field.optional) return [field.key, null];
      throw new Error('Preencha ' + field.label + '.');
    }
    if (field.kind === 'number') {
      const n = Number(value);
      const bounded = integerFields.has(field.key);
      if (!/^\d+$/.test(value) || !Number.isSafeInteger(n) || (bounded && (n < 1 || n > 2147483647))) {
        throw new Error('Informe um inteiro válido para ' + field.label + '.');
      }
      return [field.key, n];
    }
    if (field.kind === 'date') {
      const date = new Date(value);
      if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value) || !Number.isFinite(date.valueOf()) || localDate(date) !== value) {
        throw new Error('Informe uma data válida para ' + field.label + '.');
      }
      return [field.key, date.toISOString()];
    }
    return [field.key, value];
  }));
  if (typeof payload.freight_cents === 'number' && typeof payload.commission_cents === 'number' && payload.commission_cents > payload.freight_cents) {
    throw new Error('A comissão não pode exceder o valor do frete.');
  }
  if (Object.hasOwn(payload, 'driver_id') && Object.hasOwn(payload, 'vehicle_id') &&
      (payload.driver_id === null) !== (payload.vehicle_id === null)) {
    throw new Error('Motorista e veículo devem ser informados em conjunto.');
  }
  if (typeof payload.pickup_at === 'string' && typeof payload.delivery_due_at === 'string' &&
      Date.parse(payload.delivery_due_at) < Date.parse(payload.pickup_at)) {
    throw new Error('A previsão de entrega não pode anteceder a coleta.');
  }
  return payload;
}
