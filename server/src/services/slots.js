import { formatHour, parseHour, slotInstant } from '../utils/time.js';

export function generateSlots({ openTime, closeTime, timezone, date }) {
  const openHour = parseHour(openTime);
  const closeHour = parseHour(closeTime);
  if (
    !Number.isInteger(openHour) ||
    !Number.isInteger(closeHour) ||
    openHour >= closeHour
  ) {
    return [];
  }

  const slots = [];
  for (let hour = openHour; hour < closeHour; hour++) {
    const startDt = slotInstant({ date, hour, zone: timezone });
    const endDt = startDt.plus({ hours: 1 });
    slots.push({
      hour,
      startTime: formatHour(hour),
      startUtc: startDt.toJSDate(),
      endUtc: endDt.toJSDate(),
    });
  }
  return slots;
}

export function buildSlotView({
  slots,
  bookings,
  now = new Date(),
  userId = null,
  pricePerHourPaise,
}) {
  const nowMs = now.getTime();
  const activeByStartMs = new Map();

  for (const booking of bookings) {
    if (booking.status === 'CANCELLED' || booking.status === 'EXPIRED') {
      continue;
    }
    if (
      booking.status === 'HELD' &&
      (!booking.holdExpiresAt || booking.holdExpiresAt.getTime() <= nowMs)
    ) {
      // Treat expired holds as free in memory even before cleanup runs.
      continue;
    }
    activeByStartMs.set(booking.slotStart.getTime(), booking);
  }

  return slots.map((slot) => {
    const startMs = slot.startUtc.getTime();
    const booking = activeByStartMs.get(startMs);

    let status = 'FREE';
    let holdExpiresAt;
    let bookingId;

    if (startMs <= nowMs) {
      status = 'PAST';
    } else if (booking) {
      if (booking.status === 'CONFIRMED') {
        status = 'BOOKED';
      } else if (booking.status === 'HELD') {
        const isOwnHold =
          userId != null && booking.user.toString() === userId.toString();
        if (isOwnHold) {
          status = 'HELD_BY_YOU';
          holdExpiresAt = booking.holdExpiresAt.toISOString();
          bookingId = booking._id.toString();
        } else {
          status = 'HELD';
        }
      }
    }

    return {
      start: slot.startUtc.toISOString(),
      end: slot.endUtc.toISOString(),
      startTime: slot.startTime,
      hour: slot.hour,
      status,
      pricePaise: pricePerHourPaise,
      ...(holdExpiresAt !== undefined ? { holdExpiresAt, bookingId } : {}),
    };
  });
}
