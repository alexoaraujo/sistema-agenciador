export const transitions = Object.freeze({
  available: Object.freeze(['negotiating','confirmed','cancelled']),
  negotiating: Object.freeze(['available','confirmed','cancelled']),
  confirmed: Object.freeze(['collecting','cancelled']),
  collecting: Object.freeze(['in_transit','cancelled']),
  in_transit: Object.freeze(['delivered']),
  delivered: Object.freeze(['closed']),
  closed: Object.freeze([]),
  cancelled: Object.freeze([])
});
export function assertOwner(session, config) {
  // Caller MUST obtain session from a server-side cryptographically verified Auth0 session.
  if (!config?.issuer || !config?.subject || !session?.iss || !session?.sub ||
      session.iss !== config.issuer || session.sub !== config.subject) {
    throw new Error('ACCESS_DENIED');
  }
}
function integer(n, min = 0) {
  if (!Number.isSafeInteger(n) || n < min) throw new Error('INVALID_INTEGER');
  return n;
}
export function commissionCents({freightCents, mode, rate, weightKg}) {
  integer(freightCents); integer(rate); integer(weightKg, 1);
  let value;
  if (mode === 'fixed') value = BigInt(rate);
  else if (mode === 'basis_points') {
    if (rate > 10000) throw new Error('INVALID_RATE');
    value = (BigInt(freightCents)*BigInt(rate)+5000n)/10000n;
  } else if (mode === 'per_tonne') value = (BigInt(weightKg)*BigInt(rate)+500n)/1000n;
  else throw new Error('INVALID_MODE');
  return integer(Number(value));
}
export function advanceFreight(freight, target, context = {}) {
  if (!Object.hasOwn(transitions, freight.status) || !transitions[freight.status].includes(target)) throw new Error('INVALID_TRANSITION');
  const commission = integer(freight.commissionCents);
  const received = integer(freight.receivedCents);
  if (received > commission) throw new Error('OVERPAYMENT');
  if (target === 'confirmed') {
    if (!freight.driverId || !freight.vehicleId || context.documentsVerified !== true ||
        context.vehicleCompatible !== true || context.driverAvailable !== true) throw new Error('CONFIRMATION_BLOCKED');
  }
  if (target === 'delivered' && context.deliveryVerified !== true) throw new Error('DELIVERY_BLOCKED');
  if (target === 'closed' && received !== commission) throw new Error('COMMISSION_PENDING');
  if (target === 'cancelled' && received !== 0) throw new Error('REVERSAL_REQUIRED');
  return {...freight, status: target};
}
