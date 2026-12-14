import { DateTime } from 'luxon';
import { formatHour, parseHour } from '../utils/time.js';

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

  const day = DateTime.fromISO(date, { zone: timezone }).startOf('day');
  if (!day.isValid) {
    return [];
  }

  const start = day.set({ hour: openHour });
  const end =
    closeHour === 24 ? day.plus({ days: 1 }) : day.set({ hour: closeHour });

  const slots = [];
  for (
    let t = start;
    t.toMillis() < end.toMillis();
    t = t.plus({ hours: 1 })
  ) {
    const next = t.plus({ hours: 1 });
    slots.push({
      hour: t.hour,
      startTime: formatHour(t.hour),
      offsetMinutes: t.offset,
      localKey: t.toFormat("yyyy-LL-dd'T'HH':00'"),
      startUtc: t.toUTC().toJSDate(),
      endUtc: next.toUTC().toJSDate(),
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
      offsetMinutes: slot.offsetMinutes,
      status,
      pricePaise: pricePerHourPaise,
      ...(holdExpiresAt !== undefined ? { holdExpiresAt, bookingId } : {}),
    };
  });
}
