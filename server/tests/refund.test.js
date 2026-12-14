import { describe, expect, it } from 'vitest';
import { calculateRefund, describeRefund } from '../src/services/refund.js';

const HOUR_MS = 3600 * 1000;
const SLOT_START = new Date('2026-12-20T18:00:00.000Z');

describe('calculateRefund', () => {
  const cases = [
    {
      label: '48h before with dry weather -> 100% EARLY_CANCEL',
      pricePaise: 100000,
      msBefore: 48 * HOUR_MS,
      rainChance: 10,
      expected: {
        allowed: true,
        percent: 100,
        amountPaise: 100000,
        reason: 'EARLY_CANCEL',
        rainChanceUsed: 10,
      },
    },
    {
      label: 'exactly 24h00m before -> 100% EARLY_CANCEL (inclusive boundary)',
      pricePaise: 100000,
      msBefore: 24 * HOUR_MS,
      rainChance: 0,
      expected: {
        allowed: true,
        percent: 100,
        amountPaise: 100000,
        reason: 'EARLY_CANCEL',
        rainChanceUsed: 0,
      },
    },
    {
      label: '24h or more with 95% rain -> still EARLY_CANCEL (100%)',
      pricePaise: 100000,
      msBefore: 25 * HOUR_MS,
      rainChance: 95,
      expected: {
        allowed: true,
        percent: 100,
        amountPaise: 100000,
        reason: 'EARLY_CANCEL',
        rainChanceUsed: 95,
      },
    },
    {
      label: '23h59m before with rain 20% -> 50% LATE_CANCEL',
      pricePaise: 100000,
      msBefore: 24 * HOUR_MS - 60_000,
      rainChance: 20,
      expected: {
        allowed: true,
        percent: 50,
        amountPaise: 50000,
        reason: 'LATE_CANCEL',
        rainChanceUsed: 20,
      },
    },
    {
      label: 'under 24h with rain 59% -> 50% LATE_CANCEL',
      pricePaise: 120000,
      msBefore: 5 * HOUR_MS,
      rainChance: 59,
      expected: {
        allowed: true,
        percent: 50,
        amountPaise: 60000,
        reason: 'LATE_CANCEL',
        rainChanceUsed: 59,
      },
    },
    {
      label: 'under 24h with rain exactly 60% -> 100% RAIN_CHECK',
      pricePaise: 120000,
      msBefore: 5 * HOUR_MS,
      rainChance: 60,
      expected: {
        allowed: true,
        percent: 100,
        amountPaise: 120000,
        reason: 'RAIN_CHECK',
        rainChanceUsed: 60,
      },
    },
    {
      label: 'under 24h with rain 90% -> 100% RAIN_CHECK',
      pricePaise: 120000,
      msBefore: 2 * HOUR_MS,
      rainChance: 90,
      expected: {
        allowed: true,
        percent: 100,
        amountPaise: 120000,
        reason: 'RAIN_CHECK',
        rainChanceUsed: 90,
      },
    },
    {
      label: 'under 24h with unknown rainChance (null) -> 50% LATE_CANCEL',
      pricePaise: 120000,
      msBefore: 4 * HOUR_MS,
      rainChance: null,
      expected: {
        allowed: true,
        percent: 50,
        amountPaise: 60000,
        reason: 'LATE_CANCEL',
        rainChanceUsed: null,
      },
    },
    {
      label: 'under 24h with undefined rainChance -> 50% LATE_CANCEL',
      pricePaise: 120000,
      msBefore: 4 * HOUR_MS,
      rainChance: undefined,
      expected: {
        allowed: true,
        percent: 50,
        amountPaise: 60000,
        reason: 'LATE_CANCEL',
        rainChanceUsed: null,
      },
    },
    {
      label: 'odd price 99,999 paise at 50% rounds up cleanly to integer 50,000',
      pricePaise: 99999,
      msBefore: 3 * HOUR_MS,
      rainChance: 10,
      expected: {
        allowed: true,
        percent: 50,
        amountPaise: 50000,
        reason: 'LATE_CANCEL',
        rainChanceUsed: 10,
      },
    },
    {
      label: 'now equal to slotStart -> disallowed SLOT_STARTED',
      pricePaise: 100000,
      msBefore: 0,
      rainChance: 90,
      expected: {
        allowed: false,
        reason: 'SLOT_STARTED',
      },
    },
    {
      label: 'now after slotStart -> disallowed SLOT_STARTED',
      pricePaise: 100000,
      msBefore: -10 * 60_000,
      rainChance: 90,
      expected: {
        allowed: false,
        reason: 'SLOT_STARTED',
      },
    },
  ];

  it.each(cases)('$label', ({ pricePaise, msBefore, rainChance, expected }) => {
    const now = new Date(SLOT_START.getTime() - msBefore);
    const result = calculateRefund({
      pricePaise,
      slotStart: SLOT_START,
      now,
      rainChance,
    });
    expect(result).toEqual(expected);
  });

  it('supports numeric/ISO string timestamps and custom threshold', () => {
    const nowMs = SLOT_START.getTime() - 2 * HOUR_MS;
    const result = calculateRefund({
      pricePaise: 100000,
      slotStart: SLOT_START.toISOString(),
      now: nowMs,
      rainChance: 45,
      rainThreshold: 40,
    });
    expect(result.reason).toBe('RAIN_CHECK');
    expect(result.percent).toBe(100);
  });
});

describe('describeRefund', () => {
  it('describes every refund outcome cleanly', () => {
    expect(describeRefund({ allowed: false, reason: 'SLOT_STARTED' })).toMatch(
      /already started/i,
    );
    expect(
      describeRefund({ allowed: true, reason: 'EARLY_CANCEL', percent: 100 }),
    ).toMatch(/24 hours or more/i);
    expect(
      describeRefund(
        { allowed: true, reason: 'RAIN_CHECK', rainChanceUsed: 75 },
        'live',
        'weatherapi',
      ),
    ).toContain('75%');
    expect(
      describeRefund(
        { allowed: true, reason: 'RAIN_CHECK', rainChanceUsed: 75 },
        'live',
        'weatherapi',
      ),
    ).toContain('via WeatherAPI.com');
    expect(
      describeRefund(
        { allowed: true, reason: 'LATE_CANCEL', rainChanceUsed: 25 },
        'live',
        'custom-weather',
      ),
    ).toContain('via custom-weather');
    expect(
      describeRefund(
        { allowed: true, reason: 'RAIN_CHECK', rainChanceUsed: 70 },
        'booking_snapshot',
      ),
    ).toContain('recorded at booking');
    expect(
      describeRefund(
        { allowed: true, reason: 'RAIN_CHECK', rainChanceUsed: 65 },
        'cache',
      ),
    ).toContain('cached forecast');
    expect(
      describeRefund({
        allowed: true,
        reason: 'LATE_CANCEL',
        rainChanceUsed: null,
      }),
    ).toMatch(/unavailable/i);
    expect(
      describeRefund({
        allowed: true,
        reason: 'LATE_CANCEL',
        rainChanceUsed: 25,
      }),
    ).toContain('25%');
  });
});
