import { describe, expect, it } from 'vitest';
import { DateTime } from 'luxon';
import { buildSlotView, generateSlots } from '../src/services/slots.js';

describe('slots service', () => {
  it('generates 17 slots from 06:00 to 23:00 with accurate Asia/Kolkata UTC instants', () => {
    const slots = generateSlots({
      openTime: '06:00',
      closeTime: '23:00',
      timezone: 'Asia/Kolkata',
      date: '2026-12-20',
    });

    expect(slots).toHaveLength(17);
    expect(slots[0].startTime).toBe('06:00');
    expect(slots[0].hour).toBe(6);
    expect(slots[16].startTime).toBe('22:00');
    expect(slots[16].hour).toBe(22);

    // 06:00 IST (UTC+05:30) is 00:30 UTC
    expect(slots[0].startUtc.toISOString()).toBe('2026-12-20T00:30:00.000Z');
    // 22:00 IST is 16:30 UTC
    expect(slots[16].startUtc.toISOString()).toBe('2026-12-20T16:30:00.000Z');
  });

  it('supports closeTime 24:00 with last slot at 23:00 ending at next day 00:00 local', () => {
    const slots = generateSlots({
      openTime: '20:00',
      closeTime: '24:00',
      timezone: 'Asia/Kolkata',
      date: '2026-12-20',
    });

    expect(slots).toHaveLength(4);
    const last = slots[3];
    expect(last.startTime).toBe('23:00');
    const localEnd = DateTime.fromJSDate(last.endUtc, { zone: 'Asia/Kolkata' });
    expect(localEnd.toISODate()).toBe('2026-12-21');
    expect(localEnd.hour).toBe(0);
  });

  it('marks elapsed hours of today as PAST and past dates as all PAST', () => {
    const slots = generateSlots({
      openTime: '06:00',
      closeTime: '12:00',
      timezone: 'Asia/Kolkata',
      date: '2026-12-20',
    });

    // Now is 09:15 IST -> 06:00, 07:00, 08:00, 09:00 are PAST; 10:00, 11:00 are FREE
    const nowMidday = DateTime.fromISO('2026-12-20T09:15:00', {
      zone: 'Asia/Kolkata',
    }).toJSDate();
    const todayView = buildSlotView({
      slots,
      bookings: [],
      now: nowMidday,
      pricePerHourPaise: 100000,
    });
    expect(todayView.map((s) => s.status)).toEqual([
      'PAST',
      'PAST',
      'PAST',
      'PAST',
      'FREE',
      'FREE',
    ]);

    const nextDay = DateTime.fromISO('2026-12-21T08:00:00', {
      zone: 'Asia/Kolkata',
    }).toJSDate();
    const pastDateView = buildSlotView({
      slots,
      bookings: [],
      now: nextDay,
      pricePerHourPaise: 100000,
    });
    expect(pastDateView.every((s) => s.status === 'PAST')).toBe(true);
  });

  it('overlays BOOKED, CANCELLED (as FREE), expired HOLD (as FREE), and HELD vs HELD_BY_YOU', () => {
    const slots = generateSlots({
      openTime: '10:00',
      closeTime: '15:00',
      timezone: 'Asia/Kolkata',
      date: '2026-12-20',
    });
    const now = DateTime.fromISO('2026-12-20T08:00:00', {
      zone: 'Asia/Kolkata',
    }).toJSDate();

    const bookings = [
      {
        _id: 'b1',
        user: 'u1',
        slotStart: slots[0].startUtc,
        status: 'CONFIRMED',
      },
      {
        _id: 'b2',
        user: 'u1',
        slotStart: slots[1].startUtc,
        status: 'CANCELLED',
      },
      {
        _id: 'b3',
        user: 'u2',
        slotStart: slots[2].startUtc,
        status: 'HELD',
        holdExpiresAt: new Date(now.getTime() - 1000), // expired
      },
      {
        _id: 'b4',
        user: 'u1',
        slotStart: slots[3].startUtc,
        status: 'HELD',
        holdExpiresAt: new Date(now.getTime() + 120_000),
      },
      {
        _id: 'b5',
        user: 'u2',
        slotStart: slots[4].startUtc,
        status: 'HELD',
        holdExpiresAt: new Date(now.getTime() + 120_000),
      },
    ];

    const viewForU1 = buildSlotView({
      slots,
      bookings,
      now,
      userId: 'u1',
      pricePerHourPaise: 120000,
    });

    expect(viewForU1.map((s) => s.status)).toEqual([
      'BOOKED',
      'FREE',
      'FREE',
      'HELD_BY_YOU',
      'HELD',
    ]);
    expect(viewForU1[3].holdExpiresAt).toBeDefined();
    expect(viewForU1[4].holdExpiresAt).toBeUndefined();
    expect(viewForU1[4].user).toBeUndefined();
  });

  it('handles Europe/London DST spring-forward (23 slots), fall-back (25 slots), and normal day (24 slots)', () => {
    // 2026-03-29: Europe/London clocks go forward at 01:00 -> 02:00 (23 real hours)
    const spring = generateSlots({
      openTime: '00:00',
      closeTime: '24:00',
      timezone: 'Europe/London',
      date: '2026-03-29',
    });
    expect(spring).toHaveLength(23);
    expect(new Set(spring.map((s) => s.startUtc.getTime())).size).toBe(23);
    expect(spring.some((s) => s.startTime === '01:00')).toBe(false);

    // 2026-10-25: Europe/London clocks go back at 02:00 -> 01:00 (25 real hours)
    const autumn = generateSlots({
      openTime: '00:00',
      closeTime: '24:00',
      timezone: 'Europe/London',
      date: '2026-10-25',
    });
    expect(autumn).toHaveLength(25);
    const ones = autumn.filter((s) => s.startTime === '01:00');
    expect(ones).toHaveLength(2);
    expect(ones[0].startUtc.getTime()).not.toBe(ones[1].startUtc.getTime());
    expect(ones[0].offsetMinutes).toBe(60);
    expect(ones[1].offsetMinutes).toBe(0);

    // Normal London day: 24 slots
    const normal = generateSlots({
      openTime: '00:00',
      closeTime: '24:00',
      timezone: 'Europe/London',
      date: '2026-06-15',
    });
    expect(normal).toHaveLength(24);
  });
});
