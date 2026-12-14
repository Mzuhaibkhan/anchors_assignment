import { DateTime } from 'luxon';
import { env } from '../../config/env.js';
import { formatLocalDateTimeKey } from '../../utils/time.js';
import openMeteoProvider from './providers/openMeteo.js';
import weatherApiProvider from './providers/weatherApi.js';

const PROVIDER_REGISTRY = new Map([
  ['open-meteo', openMeteoProvider],
  ['weatherapi', weatherApiProvider],
]);

const weatherCache = new Map();
const inFlightRequests = new Map();
const breakers = new Map();

const FAILURE_THRESHOLD = 3;
const BACKOFF_DURATION_MS = 60 * 1000;

function getBreaker(name) {
  let state = breakers.get(name);
  if (!state) {
    state = { failures: 0, openUntilMs: 0 };
    breakers.set(name, state);
  }
  return state;
}

function isBreakerOpen(name, nowMs = Date.now()) {
  const state = getBreaker(name);
  return nowMs < state.openUntilMs;
}

function recordSuccess(name) {
  const state = getBreaker(name);
  state.failures = 0;
  state.openUntilMs = 0;
}

function recordFailure(name) {
  const state = getBreaker(name);
  state.failures += 1;
  if (state.failures >= FAILURE_THRESHOLD) {
    state.openUntilMs = Date.now() + BACKOFF_DURATION_MS;
  }
}

function getCacheKey(lat, lng) {
  return `${lat.toFixed(2)},${lng.toFixed(2)}`;
}

function getActiveProviders() {
  const rawList = process.env.WEATHER_PROVIDERS;
  const names = rawList
    ? rawList
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean)
    : env.weatherProviders;

  return names
    .map((name) => PROVIDER_REGISTRY.get(name))
    .filter((provider) => provider && provider.isEnabled());
}

function dedupe(dedupeKey, factory) {
  const existing = inFlightRequests.get(dedupeKey);
  if (existing) return existing;
  const promise = Promise.resolve()
    .then(factory)
    .finally(() => {
      inFlightRequests.delete(dedupeKey);
    });
  inFlightRequests.set(dedupeKey, promise);
  return promise;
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

export async function getRainByHour({
  lat,
  lng,
  timeoutMs,
  budgetMs,
  now = new Date(),
  timezone,
}) {
  const nowMs = now.getTime();
  const mode = process.env.WEATHER_MODE || env.WEATHER_MODE;
  const tz = timezone || process.env.DEFAULT_TIMEZONE || env.DEFAULT_TIMEZONE;

  if (mode === 'mock') {
    return {
      status: 'ok',
      provider: 'mock',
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
  const perCallCap =
    timeoutMs ??
    Number(process.env.WEATHER_TIMEOUT_MS ?? env.WEATHER_TIMEOUT_MS);
  const totalBudgetMs =
    budgetMs ??
    timeoutMs ??
    Number(process.env.WEATHER_TOTAL_BUDGET_MS ?? env.WEATHER_TOTAL_BUDGET_MS);

  const ttlMs = ttlMin * 60 * 1000;
  const staleMaxMs = staleMaxHours * 3600 * 1000;

  const hit = weatherCache.get(key);
  if (hit && nowMs - hit.fetchedAtMs < ttlMs) {
    return {
      status: 'ok',
      provider: hit.provider,
      fetchedAt: new Date(hit.fetchedAtMs).toISOString(),
      cacheAgeMs: nowMs - hit.fetchedAtMs,
      hourly: hit.hourly,
    };
  }

  const providers = getActiveProviders();
  const deadline = Date.now() + totalBudgetMs;

  for (const provider of providers) {
    if (isBreakerOpen(provider.name)) continue;

    const left = deadline - Date.now();
    if (left < 300) break;

    try {
      const effectiveTimeout = Math.min(perCallCap, left);
      const hourly = await dedupe(`${provider.name}:${key}`, () =>
        provider.fetchHourly({ lat, lng, timeoutMs: effectiveTimeout }),
      );
      recordSuccess(provider.name);
      const fetchedAtMs = Date.now();
      const entry = { provider: provider.name, fetchedAtMs, hourly };
      weatherCache.set(key, entry);
      return {
        status: 'ok',
        provider: provider.name,
        fetchedAt: new Date(fetchedAtMs).toISOString(),
        cacheAgeMs: 0,
        hourly,
      };
    } catch {
      recordFailure(provider.name);
    }
  }

  if (hit && nowMs - hit.fetchedAtMs <= staleMaxMs) {
    return {
      status: 'stale',
      provider: hit.provider,
      fetchedAt: new Date(hit.fetchedAtMs).toISOString(),
      cacheAgeMs: nowMs - hit.fetchedAtMs,
      hourly: hit.hourly,
    };
  }

  return {
    status: 'unavailable',
    provider: null,
    fetchedAt: null,
    cacheAgeMs: null,
    hourly: null,
  };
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

    const localKey =
      slot.localKey ?? formatLocalDateTimeKey(slot.startUtc, turf.timezone);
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
    provider: result.provider,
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
      budgetMs: 1500,
      now,
      timezone: turf.timezone,
    });
    if (result.status === 'unavailable' || !result.hourly) {
      return { rainChance: null, rainProvider: null };
    }
    const localKey = formatLocalDateTimeKey(slotStart, turf.timezone);
    const val = result.hourly.get(localKey);
    return typeof val === 'number'
      ? { rainChance: val, rainProvider: result.provider }
      : { rainChance: null, rainProvider: null };
  } catch {
    return { rainChance: null, rainProvider: null };
  }
}

export async function resolveRainForCancel({ booking, turf, now = new Date() }) {
  const msUntil = booking.slotStart.getTime() - now.getTime();
  if (msUntil >= 24 * 3600 * 1000) {
    return { rainChance: null, source: 'not_needed', rainProvider: null };
  }

  try {
    const [lng, lat] = turf.location.coordinates;
    const result = await getRainByHour({
      lat,
      lng,
      timeoutMs: 1500,
      budgetMs: 1500,
      now,
      timezone: turf.timezone,
    });
    const localKey = formatLocalDateTimeKey(booking.slotStart, turf.timezone);
    const value = result.hourly?.get(localKey);
    if (result.status === 'ok' && typeof value === 'number') {
      return {
        rainChance: value,
        source: 'live',
        rainProvider: result.provider,
      };
    }
    if (result.status === 'stale' && typeof value === 'number') {
      return {
        rainChance: value,
        source: 'cache',
        rainProvider: result.provider,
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
      rainProvider: booking.rainProvider ?? null,
    };
  }

  return { rainChance: null, source: 'unknown', rainProvider: null };
}

export function resetWeatherState() {
  weatherCache.clear();
  inFlightRequests.clear();
  breakers.clear();
  weatherApiProvider.resetKeys();
}
