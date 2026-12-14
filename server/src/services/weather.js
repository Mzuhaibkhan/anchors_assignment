import { z } from 'zod';
import { DateTime } from 'luxon';
import { env } from '../config/env.js';
import { formatLocalDateTimeKey } from '../utils/time.js';

const openMeteoSchema = z.object({
  hourly: z
    .object({
      time: z.array(z.string()),
      precipitation_probability: z.array(z.number().min(0).max(100).nullable()),
    })
    .refine(
      (h) => h.time.length === h.precipitation_probability.length,
      'Mismatched hourly arrays',
    ),
});

const weatherCache = new Map();
const inFlightRequests = new Map();
let consecutiveFailures = 0;
let backoffUntilMs = 0;

const FAILURE_THRESHOLD = 3;
const BACKOFF_DURATION_MS = 60 * 1000;

function getCacheKey(lat, lng) {
  return `${lat.toFixed(2)},${lng.toFixed(2)}`;
}

function buildMockHourly({ now = new Date(), timezone = 'Asia/Kolkata' }) {
  const hourly = new Map();
  const baseDay = DateTime.fromJSDate(now, { zone: timezone })
    .startOf('day')
    .minus({ days: 1 });

  for (let dayOffset = 0; dayOffset <= 16; dayOffset++) {
    const day = baseDay.plus({ days: dayOffset });
    const dateStr = day.toISODate();
    for (let hour = 0; hour < 24; hour++) {
      const hh = String(hour).padStart(2, '0');
      let prob = 30;
      if (hour >= 17 && hour <= 20) prob = 75;
      else if (hour >= 6 && hour <= 9) prob = 10;
      hourly.set(`${dateStr}T${hh}:00`, prob);
    }
  }
  return hourly;
}

async function fetchLiveForecast({ lat, lng, timeoutMs }) {
  const baseUrl = process.env.WEATHER_BASE_URL || env.WEATHER_BASE_URL;
  const url = `${baseUrl}?latitude=${lat}&longitude=${lng}&hourly=precipitation_probability&timezone=auto&forecast_days=16`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      throw new Error(`Open-Meteo HTTP ${res.status}`);
    }
    const json = await res.json();
    const parsed = openMeteoSchema.parse(json);

    const hourly = new Map();
    for (let i = 0; i < parsed.hourly.time.length; i++) {
      hourly.set(
        parsed.hourly.time[i],
        parsed.hourly.precipitation_probability[i],
      );
    }
    return hourly;
  } finally {
    clearTimeout(timer);
  }
}

export async function getRainByHour({
  lat,
  lng,
  timeoutMs,
  now = new Date(),
  timezone,
}) {
  const nowMs = now.getTime();
  const mode = process.env.WEATHER_MODE || env.WEATHER_MODE;
  const tz = timezone || process.env.DEFAULT_TIMEZONE || env.DEFAULT_TIMEZONE;

  if (mode === 'mock') {
    return {
      status: 'ok',
      fetchedAt: now.toISOString(),
      cacheAgeMs: 0,
      hourly: buildMockHourly({ now, timezone: tz }),
    };
  }

  const key = getCacheKey(lat, lng);
  const ttlMin = Number(
    process.env.WEATHER_CACHE_TTL_MIN ?? env.WEATHER_CACHE_TTL_MIN,
  );
  const staleMaxHours = Number(
    process.env.WEATHER_STALE_MAX_HOURS ?? env.WEATHER_STALE_MAX_HOURS,
  );
  const effectiveTimeoutMs =
    timeoutMs ??
    Number(process.env.WEATHER_TIMEOUT_MS ?? env.WEATHER_TIMEOUT_MS);

  const ttlMs = ttlMin * 60 * 1000;
  const staleMaxMs = staleMaxHours * 3600 * 1000;

  const cached = weatherCache.get(key);
  if (cached && nowMs - cached.fetchedAtMs < ttlMs) {
    return {
      status: 'ok',
      fetchedAt: new Date(cached.fetchedAtMs).toISOString(),
      cacheAgeMs: nowMs - cached.fetchedAtMs,
      hourly: cached.hourly,
    };
  }

  const serveStaleOrUnavailable = () => {
    if (cached && nowMs - cached.fetchedAtMs <= staleMaxMs) {
      return {
        status: 'stale',
        fetchedAt: new Date(cached.fetchedAtMs).toISOString(),
        cacheAgeMs: nowMs - cached.fetchedAtMs,
        hourly: cached.hourly,
      };
    }
    return {
      status: 'unavailable',
      fetchedAt: null,
      cacheAgeMs: null,
      hourly: null,
    };
  };

  if (nowMs < backoffUntilMs) {
    return serveStaleOrUnavailable();
  }

  let pending = inFlightRequests.get(key);
  if (!pending) {
    pending = fetchLiveForecast({ lat, lng, timeoutMs: effectiveTimeoutMs })
      .then((hourly) => {
        const fetchedAtMs = Date.now();
        weatherCache.set(key, { fetchedAtMs, hourly });
        consecutiveFailures = 0;
        backoffUntilMs = 0;
        return {
          status: 'ok',
          fetchedAt: new Date(fetchedAtMs).toISOString(),
          cacheAgeMs: 0,
          hourly,
        };
      })
      .catch(() => {
        consecutiveFailures += 1;
        if (consecutiveFailures >= FAILURE_THRESHOLD) {
          backoffUntilMs = Date.now() + BACKOFF_DURATION_MS;
        }
        return null;
      })
      .finally(() => {
        inFlightRequests.delete(key);
      });
    inFlightRequests.set(key, pending);
  }

  const liveResult = await pending;
  if (liveResult) {
    return liveResult;
  }

  return serveStaleOrUnavailable();
}

export async function getWeatherForSlots({ turf, date, slots, now = new Date() }) {
  const [lng, lat] = turf.location.coordinates;
  const threshold = Number(process.env.RAIN_THRESHOLD ?? env.RAIN_THRESHOLD);
  const result = await getRainByHour({
    lat,
    lng,
    now,
    timezone: turf.timezone,
  });

  const mappedSlots = slots.map((slot) => {
    if (slot.startUtc.getTime() <= now.getTime()) {
      return {
        start: slot.startUtc.toISOString(),
        rainChance: null,
        status: 'past',
        high: false,
      };
    }

    if (result.status === 'unavailable' || !result.hourly) {
      return {
        start: slot.startUtc.toISOString(),
        rainChance: null,
        status: 'unavailable',
        high: false,
      };
    }

    const localKey = formatLocalDateTimeKey(slot.startUtc, turf.timezone);
    if (!result.hourly.has(localKey)) {
      return {
        start: slot.startUtc.toISOString(),
        rainChance: null,
        status: 'out_of_range',
        high: false,
      };
    }

    const rainChance = result.hourly.get(localKey);
    if (rainChance === null) {
      return {
        start: slot.startUtc.toISOString(),
        rainChance: null,
        status: 'unavailable',
        high: false,
      };
    }

    return {
      start: slot.startUtc.toISOString(),
      rainChance,
      status: result.status,
      high: rainChance >= threshold,
    };
  });

  return {
    date,
    status: result.status,
    fetchedAt: result.fetchedAt,
    threshold,
    slots: mappedSlots,
  };
}

export async function getBestEffortSlotRain({ turf, slotStart, now = new Date() }) {
  try {
    const [lng, lat] = turf.location.coordinates;
    const result = await getRainByHour({
      lat,
      lng,
      timeoutMs: 1500,
      now,
      timezone: turf.timezone,
    });
    if (result.status === 'unavailable' || !result.hourly) {
      return null;
    }
    const localKey = formatLocalDateTimeKey(slotStart, turf.timezone);
    const val = result.hourly.get(localKey);
    return typeof val === 'number' ? val : null;
  } catch {
    return null;
  }
}

export async function resolveRainForCancel({ booking, turf, now = new Date() }) {
  const msUntil = booking.slotStart.getTime() - now.getTime();
  if (msUntil >= 24 * 3600 * 1000) {
    return { rainChance: null, source: 'not_needed' };
  }

  try {
    const [lng, lat] = turf.location.coordinates;
    const result = await getRainByHour({
      lat,
      lng,
      timeoutMs: 1500,
      now,
      timezone: turf.timezone,
    });
    const localKey = formatLocalDateTimeKey(booking.slotStart, turf.timezone);
    const value = result.hourly?.get(localKey);
    if (result.status === 'ok' && typeof value === 'number') {
      return { rainChance: value, source: 'live' };
    }
    if (result.status === 'stale' && typeof value === 'number') {
      return {
        rainChance: value,
        source: 'cache',
        cacheAgeMinutes: Math.round((result.cacheAgeMs ?? 0) / 60000),
      };
    }
  } catch {
    // Fall through to booking snapshot or unknown.
  }

  if (typeof booking.rainChanceAtBooking === 'number') {
    return {
      rainChance: booking.rainChanceAtBooking,
      source: 'booking_snapshot',
    };
  }

  return { rainChance: null, source: 'unknown' };
}

export function resetWeatherState() {
  weatherCache.clear();
  inFlightRequests.clear();
  consecutiveFailures = 0;
  backoffUntilMs = 0;
}
