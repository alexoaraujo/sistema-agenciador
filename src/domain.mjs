export const transitions = Object.freeze({
  available: Object.freeze(['negotiating','confirmed','cancelled']),
  negotiating: Object.freeze(['available','confirmed','cancelled']),
  confirmed: Object.freeze(['collecting']),
  collecting: Object.freeze(['in_transit']),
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
  const cents = integer(Number(value));
  if (cents > freightCents) throw new Error('COMMISSION_EXCEEDS_FREIGHT');
  return cents;
}
// Only server-loaded records may be supplied; this function does not authenticate callers.
export function confirmationEligible({load, vehicle, driver, at} = {}) {
  const timestamp = typeof at === 'string' ? Date.parse(at) : NaN;
  const checked = value => typeof value === 'string' && Number.isFinite(Date.parse(value)) && Date.parse(value) <= timestamp;
  const id = value => typeof value === 'string' && value.trim().length > 0;
  const positive = value => Number.isSafeInteger(value) && value > 0;
  return Boolean(load && vehicle && driver && Number.isFinite(timestamp) &&
    id(load.id) && id(vehicle.id) && id(driver.id) &&
    driver.availability === 'available' && driver.archivedAt === null &&
    vehicle.archivedAt === null && vehicle.driverId === driver.id &&
    typeof vehicle.plate === 'string' && /^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/.test(vehicle.plate) &&
    checked(driver.documentsCheckedAt) && checked(vehicle.documentsCheckedAt) &&
    id(load.vehicleKind) && load.vehicleKind === vehicle.kind &&
    positive(load.weightKg) && positive(vehicle.capacityKg) && vehicle.capacityKg >= load.weightKg);
}
export function advanceFreight(freight, target, context = {}) {
  if (!Object.hasOwn(transitions, freight.status) || !transitions[freight.status].includes(target)) throw new Error('INVALID_TRANSITION');
  const commission = integer(freight.commissionCents);
  const received = integer(freight.receivedCents);
  if (received > commission) throw new Error('OVERPAYMENT');
  if (target === 'confirmed') {
    if (!freight.loadId || freight.loadId !== context.load?.id ||
        freight.driverId !== context.driver?.id || freight.vehicleId !== context.vehicle?.id ||
        !confirmationEligible(context)) throw new Error('CONFIRMATION_BLOCKED');
  }
  const evidence = context.deliveryEvidence;
  if (target === 'delivered' &&
      (!evidence || typeof evidence.reference !== 'string' ||
       !evidence.reference.trim() || evidence.reference.trim().length > 500 ||
       typeof evidence.sha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(evidence.sha256))) {
    throw new Error('DELIVERY_BLOCKED');
  }
  if (target === 'closed' && received !== commission) throw new Error('COMMISSION_PENDING');
  if (target === 'cancelled' && received !== 0) throw new Error('REVERSAL_REQUIRED');
  return {
    ...freight,
    status: target,
    ...(target === 'delivered' ? {
      deliveryEvidence: {
        reference: evidence.reference.trim(),
        sha256: evidence.sha256.toLowerCase(),
      },
    } : {}),
  };
}
