import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { DateTime } from 'luxon';
import { app } from '../src/app.js';
import { getRainByHour, resetWeatherState } from '../src/services/weather.js';
import { bookSlot, createTurf, createUser, dateInZone } from './helpers.js';

describe('weather resilience, provider fallback chain, key rotation, and fail-open booking', () => {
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
    expect(res500.body.provider).toBeNull();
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
    expect(resNull.body.provider).toBe('open-meteo');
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

    const parallel = await Promise.all(
      Array.from({ length: 10 }, () =>
        getRainByHour({ lat: 12.9711, lng: 77.6412, now: baseTime }),
      ),
    );
    expect(fetchCalls).toBe(1);
    expect(parallel.every((r) => r.status === 'ok' && r.provider === 'open-meteo')).toBe(true);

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
    expect(staleRes.provider).toBe('open-meteo');
    expect(staleRes.hourly.get('2026-12-20T12:00')).toBe(68);

    const plus7h = new Date(baseTime.getTime() + 7 * 3600_000);
    vi.setSystemTime(plus7h);
    const expiredCacheRes = await getRainByHour({
      lat: 12.9711,
      lng: 77.6412,
      now: plus7h,
    });
    expect(expiredCacheRes.status).toBe('unavailable');
    expect(expiredCacheRes.provider).toBeNull();
  });

  it('falls back to weatherapi when open-meteo fails, skips fallback when primary succeeds, and records rainProvider on booking & refund', async () => {
    process.env.WEATHER_MODE = 'live';
    process.env.WEATHERAPI_KEY = 'wapi-key-1';

    const owner = await createUser();
    const player = await createUser();
    const turf = await createTurf(owner.user.id, { pricePerHourPaise: 150000 });

    const fixedNow = new Date('2026-12-20T04:00:00.000Z'); // 09:30 IST
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(fixedNow);

    const date = '2026-12-20';
    const dayPlus5 = '2026-12-25';

    // 1. Primary succeeds -> WeatherAPI is never called.
    const fetchMockPrimaryOk = vi.fn(async (url) => {
      expect(url).toContain('open-meteo.com');
      return {
        ok: true,
        status: 200,
        json: async () => ({
          hourly: {
            time: [`${date}T18:00`],
            precipitation_probability: [25],
          },
        }),
      };
    });
    vi.stubGlobal('fetch', fetchMockPrimaryOk);
    const primaryRes = await getRainByHour({
      lat: 12.97,
      lng: 77.64,
      now: fixedNow,
    });
    expect(primaryRes.provider).toBe('open-meteo');
    expect(fetchMockPrimaryOk).toHaveBeenCalledTimes(1);

    // 2. Primary fails -> WeatherAPI succeeds and normalizes `YYYY-MM-DD HH:00` keys; date > day 3 gives out_of_range.
    resetWeatherState();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url) => {
        if (url.includes('open-meteo.com')) {
          return { ok: false, status: 500 };
        }
        expect(url).toContain('weatherapi.com/v1/forecast.json');
        expect(url).toContain('key=wapi-key-1');
        return {
          ok: true,
          status: 200,
          json: async () => ({
            forecast: {
              forecastday: [
                {
                  hour: [
                    { time: `${date} 18:00`, chance_of_rain: 82 },
                  ],
                },
              ],
            },
          }),
        };
      }),
    );

    const weatherEndpoint = await request(app).get(
      `/api/turfs/${turf._id}/weather?date=${date}`,
    );
    expect(weatherEndpoint.status).toBe(200);
    expect(weatherEndpoint.body.status).toBe('ok');
    expect(weatherEndpoint.body.provider).toBe('weatherapi');
    const slot18Utc = DateTime.fromISO(`${date}T18:00`, {
      zone: 'Asia/Kolkata',
    })
      .toUTC()
      .toISO();
    expect(
      weatherEndpoint.body.slots.find((s) => s.start === slot18Utc),
    ).toMatchObject({
      rainChance: 82,
      status: 'ok',
      high: true,
    });

    // Day 5 beyond WeatherAPI's 3-day window -> out_of_range
    const day5Endpoint = await request(app).get(
      `/api/turfs/${turf._id}/weather?date=${dayPlus5}`,
    );
    expect(day5Endpoint.status).toBe(200);
    expect(
      day5Endpoint.body.slots.every((s) => s.status === 'out_of_range'),
    ).toBe(true);

    // Booking and cancellation store rainProvider and refund message cites WeatherAPI.com.
    const bookRes = await bookSlot({
      token: player.token,
      turfId: turf._id,
      date,
      startTime: '18:00',
    });
    expect(bookRes.status).toBe(201);
    expect(bookRes.body.booking.rainChanceAtBooking).toBe(82);
    expect(bookRes.body.booking.rainProvider).toBe('weatherapi');

    const cancelRes = await request(app)
      .post(`/api/bookings/${bookRes.body.booking._id}/cancel`)
      .set('Authorization', `Bearer ${player.token}`)
      .send({});
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.booking.refund.rainProvider).toBe('weatherapi');
    expect(cancelRes.body.message).toContain('WeatherAPI.com');
  });

  it('rotates multiple comma-separated WEATHERAPI_KEY values on 429/401 and isolates per-provider breakers', async () => {
    process.env.WEATHER_MODE = 'live';
    process.env.WEATHERAPI_KEY = 'wkey-1, wkey-2';

    const usedUrls = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url) => {
        usedUrls.push(url);
        if (url.includes('open-meteo.com')) {
          return { ok: false, status: 500 };
        }
        if (url.includes('key=wkey-1')) {
          return { ok: false, status: 429 };
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            forecast: {
              forecastday: [
                { hour: [{ time: '2026-12-20 18:00', chance_of_rain: 64 }] },
              ],
            },
          }),
        };
      }),
    );

    const res1 = await getRainByHour({ lat: 12.97, lng: 77.64, now: new Date() });
    expect(res1.status).toBe('ok');
    expect(res1.provider).toBe('weatherapi');
    expect(res1.hourly.get('2026-12-20T18:00')).toBe(64);
    expect(usedUrls.some((u) => u.includes('key=wkey-1'))).toBe(true);
    expect(usedUrls.some((u) => u.includes('key=wkey-2'))).toBe(true);

    // Trip open-meteo's circuit breaker with 3 failures on distinct coords; verify 4th call skips open-meteo entirely while weatherapi keeps working.
    resetWeatherState();
    let omCalls = 0;
    let waCalls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url) => {
        if (url.includes('open-meteo.com')) {
          omCalls += 1;
          return { ok: false, status: 500 };
        }
        waCalls += 1;
        return {
          ok: true,
          status: 200,
          json: async () => ({
            forecast: {
              forecastday: [
                { hour: [{ time: '2026-12-20 18:00', chance_of_rain: 40 }] },
              ],
            },
          }),
        };
      }),
    );

    await getRainByHour({ lat: 10.0, lng: 70.0, now: new Date() });
    await getRainByHour({ lat: 11.0, lng: 71.0, now: new Date() });
    await getRainByHour({ lat: 12.0, lng: 72.0, now: new Date() });
    expect(omCalls).toBe(3);
    expect(waCalls).toBe(3);

    const afterOpen = await getRainByHour({
      lat: 13.0,
      lng: 73.0,
      now: new Date(),
    });
    expect(omCalls).toBe(3); // skipped because open-meteo breaker is open
    expect(waCalls).toBe(4); // second provider still served cleanly
    expect(afterOpen.provider).toBe('weatherapi');
  });

  it('respects total latency budget and allows booking even when all weather providers fail', async () => {
    process.env.WEATHER_MODE = 'live';
    process.env.WEATHERAPI_KEY = 'wkey-budget';

    const owner = await createUser();
    const player = await createUser();
    const turf = await createTurf(owner.user.id);

    // Exceed budget on primary -> secondary is skipped because < 300ms remains.
    let waCalled = false;
    vi.stubGlobal(
      'fetch',
      vi.fn((url, { signal }) => {
        if (url.includes('weatherapi.com')) {
          waCalled = true;
        }
        return new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'));
          });
        });
      }),
    );

    const budgetRes = await getRainByHour({
      lat: 12.97,
      lng: 77.64,
      budgetMs: 250,
      timeoutMs: 250,
      now: new Date(),
    });
    expect(budgetRes.status).toBe('unavailable');
    expect(waCalled).toBe(false);

    // Fail all providers completely and prove booking still succeeds fail-open.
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
    expect(bookRes.body.booking.rainProvider).toBeNull();
  });

  it('marks elapsed hours of today as status past with rainChance null', async () => {
    process.env.WEATHER_MODE = 'mock';
    const owner = await createUser();
    const turf = await createTurf(owner.user.id, {
      openTime: '06:00',
      closeTime: '14:00',
    });

    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-20T04:30:00.000Z')); // 10:00 IST

    const res = await request(app).get(
      `/api/turfs/${turf._id}/weather?date=2026-12-20`,
    );
    expect(res.status).toBe(200);
    const pastHours = res.body.slots.slice(0, 5); // 06:00..10:00 IST (10:00 <= now)
    expect(pastHours.every((s) => s.status === 'past' && s.rainChance === null)).toBe(
      true,
    );
    const futureHours = res.body.slots.slice(5); // 11:00..13:00 IST
    expect(futureHours.every((s) => s.status === 'ok' && s.rainChance === 30)).toBe(
      true,
    );
  });
});
