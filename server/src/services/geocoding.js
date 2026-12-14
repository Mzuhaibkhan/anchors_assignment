import { z } from 'zod';
import { env } from '../config/env.js';
import { HttpError } from '../utils/HttpError.js';

const nominatimItemSchema = z.object({
  lat: z.coerce.number().finite().min(-90).max(90),
  lon: z.coerce.number().finite().min(-180).max(180),
  display_name: z.string().min(1),
});

const geoapifyResponseSchema = z.object({
  features: z.array(
    z.object({
      geometry: z.object({
        coordinates: z.tuple([
          z.number().finite().min(-180).max(180),
          z.number().finite().min(-90).max(90),
        ]),
      }),
      properties: z.object({
        formatted: z.string().min(1),
      }),
    }),
  ),
});

const geocodeCache = new Map();
let throttleChain = Promise.resolve();
let lastCallAt = 0;

function normalizeAddress(address) {
  return address.trim().toLowerCase().replace(/\s+/g, ' ');
}

function enqueueThrottled(task, minIntervalMs) {
  const run = throttleChain.then(async () => {
    if (minIntervalMs > 0 && lastCallAt > 0) {
      const waitMs = minIntervalMs - (Date.now() - lastCallAt);
      if (waitMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, waitMs));
      }
    }
    try {
      return await task();
    } finally {
      lastCallAt = Date.now();
    }
  });
  throttleChain = run.catch(() => {});
  return run;
}

async function fetchWithTimeout(url, options, timeoutMs = 5000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function callNominatim(address) {
  const params = new URLSearchParams({
    q: address,
    format: 'jsonv2',
    limit: '1',
    addressdetails: '1',
  });
  const countryCodes = process.env.GEOCODER_COUNTRY_CODES ?? env.GEOCODER_COUNTRY_CODES;
  if (countryCodes) {
    params.set('countrycodes', countryCodes);
  }

  const url = `https://nominatim.openstreetmap.org/search?${params.toString()}`;
  const res = await fetchWithTimeout(
    url,
    {
      headers: {
        'User-Agent': process.env.GEOCODER_USER_AGENT ?? env.GEOCODER_USER_AGENT,
        Accept: 'application/json',
      },
    },
    5000,
  );

  if (!res.ok) {
    const err = new Error(`Nominatim HTTP ${res.status}`);
    err.upstreamStatus = res.status;
    throw err;
  }

  const data = await res.json();
  const list = z.array(nominatimItemSchema).parse(data);
  if (list.length === 0) {
    return null;
  }
  return {
    lat: list[0].lat,
    lng: list[0].lon,
    displayName: list[0].display_name,
  };
}

async function callGeoapify(address) {
  const apiKey = process.env.GEOAPIFY_API_KEY ?? env.GEOAPIFY_API_KEY;
  if (!apiKey) return undefined;

  const params = new URLSearchParams({
    text: address,
    limit: '1',
    apiKey,
  });
  const countryCodes = process.env.GEOCODER_COUNTRY_CODES ?? env.GEOCODER_COUNTRY_CODES;
  if (countryCodes) {
    params.set('filter', `countrycode:${countryCodes}`);
  }

  const url = `https://api.geoapify.com/v1/geocode/search?${params.toString()}`;
  const res = await fetchWithTimeout(url, { headers: { Accept: 'application/json' } }, 5000);
  if (!res.ok) {
    throw new Error(`Geoapify HTTP ${res.status}`);
  }

  const parsed = geoapifyResponseSchema.parse(await res.json());
  if (parsed.features.length === 0) {
    return null;
  }

  const feature = parsed.features[0];
  return {
    lng: feature.geometry.coordinates[0],
    lat: feature.geometry.coordinates[1],
    displayName: feature.properties.formatted,
  };
}

export async function geocode(address, options = {}) {
  const key = normalizeAddress(address);
  if (geocodeCache.has(key)) {
    return geocodeCache.get(key);
  }

  const minIntervalMs =
    options.minIntervalMs ??
    ((process.env.NODE_ENV ?? env.NODE_ENV) === 'test' ? 0 : 1100);

  const result = await enqueueThrottled(async () => {
    // Re-check cache once inside queue in case identical concurrent calls lined up.
    if (geocodeCache.has(key)) {
      return geocodeCache.get(key);
    }

    try {
      const nominatimResult = await callNominatim(address);
      if (nominatimResult === null) {
        throw new HttpError(
          422,
          'ADDRESS_NOT_FOUND',
          'Could not locate that address. Try adding a city or nearby landmark.',
        );
      }
      geocodeCache.set(key, nominatimResult);
      return nominatimResult;
    } catch (err) {
      if (err instanceof HttpError) throw err;

      // Fallback provider if Geoapify API key is configured.
      const apiKey = process.env.GEOAPIFY_API_KEY ?? env.GEOAPIFY_API_KEY;
      if (apiKey) {
        try {
          const fallbackResult = await callGeoapify(address);
          if (fallbackResult === null) {
            throw new HttpError(
              422,
              'ADDRESS_NOT_FOUND',
              'Could not locate that address. Try adding a city or nearby landmark.',
            );
          }
          if (fallbackResult) {
            geocodeCache.set(key, fallbackResult);
            return fallbackResult;
          }
        } catch (fallbackErr) {
          if (fallbackErr instanceof HttpError) throw fallbackErr;
        }
      }

      throw new HttpError(
        503,
        'GEOCODER_UNAVAILABLE',
        'Address geocoding service is temporarily unavailable. Please try again shortly.',
      );
    }
  }, minIntervalMs);

  return result;
}

export function clearGeocodeCache() {
  geocodeCache.clear();
  lastCallAt = 0;
}
