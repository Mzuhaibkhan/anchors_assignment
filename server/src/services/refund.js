const ONE_DAY_MS = 24 * 3600 * 1000;

export function calculateRefund({
  pricePaise,
  slotStart,
  now,
  rainChance,
  rainThreshold = 60,
}) {
  const slotStartMs =
    slotStart instanceof Date ? slotStart.getTime() : new Date(slotStart).getTime();
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  const msUntil = slotStartMs - nowMs;

  if (msUntil <= 0) {
    return { allowed: false, reason: 'SLOT_STARTED' };
  }

  let percent;
  let reason;

  if (msUntil >= ONE_DAY_MS) {
    percent = 100;
    reason = 'EARLY_CANCEL';
  } else if (rainChance != null && rainChance >= rainThreshold) {
    percent = 100;
    reason = 'RAIN_CHECK';
  } else {
    percent = 50;
    reason = 'LATE_CANCEL';
  }

  const amountPaise = Math.round((pricePaise * percent) / 100);
  return {
    allowed: true,
    percent,
    amountPaise,
    reason,
    rainChanceUsed: rainChance ?? null,
  };
}

export function describeRefund(result, rainSource = 'unknown') {
  if (!result.allowed) {
    return 'Slot has already started and cannot be cancelled.';
  }

  if (result.reason === 'EARLY_CANCEL') {
    return '100% refund. Cancelled 24 hours or more before slot start.';
  }

  if (result.reason === 'RAIN_CHECK') {
    const sourceLabel =
      rainSource === 'booking_snapshot'
        ? ' (recorded at booking)'
        : rainSource === 'cache'
          ? ' (recent cached forecast)'
          : '';
    return `100% refund. Rain check: ${result.rainChanceUsed}% chance of rain${sourceLabel}.`;
  }

  if (result.rainChanceUsed == null) {
    return '50% refund. Rain data was unavailable, so the standard late-cancellation rule was applied.';
  }

  return `50% refund. Cancelled within 24 hours with ${result.rainChanceUsed}% chance of rain (below threshold).`;
}
