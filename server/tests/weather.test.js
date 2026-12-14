import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { app } from '../src/app.js';
import { getRainByHour, resetWeatherState } from '../src/services/weather.js';
import { bookSlot, createTurf, createUser, dateInZone } from './helpers.js';

describe('weather resilience, caching, deduplication, and fail-open booking', () => {
  it('handles timeout, 500, invalid JSON, and null probabilities without throwing', async () => {
    process.env.WEATHER_MODE = 'live';
    const owner = await createUser();
    const turf = await createTurf(owner.user.id);
    const date = dateInZone(2);

    // 1. Upstream HTTP 500
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: false, status: 500 }),
    );
    const res500 = await request(app).get(
      `/api/turfs/${turf._id}/weather?date=${date}`,
    );
    expect(res500.status).toBe(200);
    expect(res500.body.status).toBe('unavailable');
    expect(res500.body.slots.every((s) => s.rainChance === null)).toBe(true);

    // 2. Invalid JSON shape
    resetWeatherState();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ unexpected: true }),
      }),
    );
    const resBadJson = await getRainByHour({
      lat: 12.97,
      lng: 77.64,
      now: new Date(),
    });
    expect(resBadJson.status).toBe('unavailable');

    // 3. Timeout respecting AbortSignal
    resetWeatherState();
    vi.stubGlobal(
      'fetch',
      vi.fn((_url, { signal }) => {
        return new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'));
          });
        });
      }),
    );
    const resTimeout = await getRainByHour({
      lat: 12.97,
      lng: 77.64,
      timeoutMs: 30,
      now: new Date(),
    });
    expect(resTimeout.status).toBe('unavailable');

    // 4. Null probability for a slot hour
    resetWeatherState();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          hourly: {
            time: [`${date}T10:00`, `${date}T11:00`],
            precipitation_probability: [null, 45],
          },
        }),
      }),
    );
    const resNull = await request(app).get(
      `/api/turfs/${turf._id}/weather?date=${date}`,
    );
    expect(resNull.status).toBe(200);
    const slot10 = resNull.body.slots.find((s) => s.start.includes('04:30'));
    const slot11 = resNull.body.slots.find((s) => s.start.includes('05:30'));
    expect(slot10.status).toBe('unavailable');
    expect(slot10.rainChance).toBeNull();
    expect(slot11.status).toBe('ok');
    expect(slot11.rainChance).toBe(45);
  });

  it('serves stale cache on failure up to max age, rejects too-old stale cache, and deduplicates parallel requests', async () => {
    process.env.WEATHER_MODE = 'live';
    const baseTime = new Date('2026-12-20T04:00:00.000Z');
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(baseTime);

    let fetchCalls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        fetchCalls += 1;
        await new Promise((r) => setTimeout(r, 20));
        return {
          ok: true,
          status: 200,
          json: async () => ({
            hourly: {
              time: ['2026-12-20T12:00'],
              precipitation_probability: [68],
            },
          }),
        };
      }),
    );

    // 10 simultaneous calls for same rounded coordinates -> 1 upstream call
    const parallel = await Promise.all(
      Array.from({ length: 10 }, () =>
        getRainByHour({ lat: 12.9711, lng: 77.6412, now: baseTime }),
      ),
    );
    expect(fetchCalls).toBe(1);
    expect(parallel.every((r) => r.status === 'ok')).toBe(true);

    // Advance 45 min (beyond 30 min TTL, within 6h stale cap) while upstream fails -> stale served
    const plus45m = new Date(baseTime.getTime() + 45 * 60_000);
    vi.setSystemTime(plus45m);
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: false, status: 503 }),
    );
    const staleRes = await getRainByHour({
      lat: 12.9711,
      lng: 77.6412,
      now: plus45m,
    });
    expect(staleRes.status).toBe('stale');
    expect(staleRes.hourly.get('2026-12-20T12:00')).toBe(68);

    // Advance 7 hours (beyond 6h stale cap) -> unavailable
    const plus7h = new Date(baseTime.getTime() + 7 * 3600_000);
    vi.setSystemTime(plus7h);
    const expiredCacheRes = await getRainByHour({
      lat: 12.9711,
      lng: 77.6412,
      now: plus7h,
    });
    expect(expiredCacheRes.status).toBe('unavailable');
  });

  it('marks dates beyond forecast window as out_of_range and allows booking even when weather service fails', async () => {
    process.env.WEATHER_MODE = 'live';
    const owner = await createUser();
    const player = await createUser();
    const turf = await createTurf(owner.user.id);

    const farDate = dateInZone(25);
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          hourly: {
            time: [`${dateInZone(1)}T10:00`],
            precipitation_probability: [20],
          },
        }),
      }),
    );

    const outOfRangeRes = await request(app).get(
      `/api/turfs/${turf._id}/weather?date=${farDate}`,
    );
    expect(outOfRangeRes.status).toBe(200);
    expect(
      outOfRangeRes.body.slots.every((s) => s.status === 'out_of_range'),
    ).toBe(true);

    // Now fail weather completely and prove booking still succeeds (fail-open).
    resetWeatherState();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(new Error('Network down')),
    );

    const bookRes = await bookSlot({
      token: player.token,
      turfId: turf._id,
      date: dateInZone(3),
      startTime: '18:00',
    });
    expect(bookRes.status).toBe(201);
    expect(bookRes.body.booking.status).toBe('CONFIRMED');
    expect(bookRes.body.booking.rainChanceAtBooking).toBeNull();
  });
});
