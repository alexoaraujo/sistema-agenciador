const graph = Object.freeze({
  disponivel: ['negociacao','cancelado'],
  negociacao: ['disponivel','confirmado','cancelado'],
  confirmado: ['coleta','cancelado'],
  coleta: ['transito','cancelado'],
  transito: ['entregue'],
  entregue: ['encerrado'],
  encerrado: [], cancelado: []
});
const money = n => Number.isSafeInteger(n) && n >= 0;
export function ownerAccess(session, expectedSub) {
  // Only accept a session verified by the server-side identity SDK.
  if (typeof expectedSub !== 'string' || !expectedSub.trim()) return 503;
  if (!session?.user?.sub) return 401;
  return session.user.sub === expectedSub ? 200 : 403;
}
export function commissionCents({mode, freightCents, weightKg, rate}) {
  if (![freightCents, weightKg, rate].every(money)) throw Error('INVALID_INPUT');
  // Percentage uses basis points; per-ton rate is cents per 1000 kg.
  if (mode === 'percentual' && rate > 10000) throw Error('INVALID_RATE');
  let value;
  if (mode === 'fixo') value = BigInt(rate);
  else if (mode === 'percentual') value = (BigInt(freightCents)*BigInt(rate)+5000n)/10000n;
  else if (mode === 'tonelada') value = (BigInt(weightKg)*BigInt(rate)+500n)/1000n;
  else throw Error('INVALID_MODE');
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw Error('OVERFLOW');
  return Number(value);
}
export function eligible(load, vehicle, driver) {
  return !!load && !!vehicle && !!driver && driver.available === true &&
    driver.documentsValid === true && vehicle.documentsValid === true &&
    driver.id === vehicle.driverId && load.vehicleType === vehicle.type &&
    Number.isSafeInteger(load.weightKg) && load.weightKg > 0 &&
    Number.isSafeInteger(vehicle.capacityKg) && vehicle.capacityKg >= load.weightKg;
}
export function transition(from, to, {assigned=false, checked=false, received=0, commission=0}={}) {
  if (!Object.hasOwn(graph,from) || !graph[from].includes(to)) throw Error('INVALID_TRANSITION');
  if (!money(received)||!money(commission)||received>commission) throw Error('INVALID_BALANCE');
  if (to==='confirmado' && !(assigned && checked)) throw Error('CONFIRMATION_BLOCKED');
  if (to==='encerrado' && received!==commission) throw Error('COMMISSION_PENDING');
  if (to==='cancelado' && received!==0) throw Error('REFUND_REQUIRED');
  return to;
}
