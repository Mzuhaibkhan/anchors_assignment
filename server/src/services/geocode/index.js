import { env } from '../../config/env.js';
import { HttpError } from '../../utils/HttpError.js';
import { haversineMeters } from '../../utils/geo.js';
import geoapifyProvider from './providers/geoapify.js';
import nominatimProvider from './providers/nominatim.js';

const PROVIDER_REGISTRY = new Map([
  ['geoapify', geoapifyProvider],
  ['nominatim', nominatimProvider],
]);

const saveCache = new Map();
const oneCache = new Map();

function normalizeAddress(address) {
  return address.trim().toLowerCase().replace(/\s+/g, ' ');
}

function getActiveProviders() {
  const rawList = process.env.GEOCODE_PROVIDERS;
  const names = rawList
    ? rawList
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean)
    : env.geocodeProviders;

  return names
    .map((name) => PROVIDER_REGISTRY.get(name))
    .filter((provider) => provider && provider.isEnabled());
}

export async function geocodeForSave(address) {
  const norm = normalizeAddress(address);
  if (saveCache.has(norm)) {
    return saveCache.get(norm);
  }

  const providers = getActiveProviders();
  if (providers.length === 0) {
    throw new HttpError(
      503,
      'GEOCODER_UNAVAILABLE',
      'No geocoding providers are configured.',
    );
  }

  const settled = await Promise.allSettled(
    providers.map((p) => p.geocode(address, { timeoutMs: 5000 })),
  );
  const results = settled
    .filter((s) => s.status === 'fulfilled' && s.value)
    .map((s) => s.value);
  const anyError = settled.some((s) => s.status === 'rejected');

  if (results.length === 0) {
    if (anyError) {
      throw new HttpError(
        503,
        'GEOCODER_UNAVAILABLE',
        'Address geocoding service is temporarily unavailable. Please try again shortly.',
      );
    }
    throw new HttpError(
      422,
      'ADDRESS_NOT_FOUND',
      'Could not locate that address. Try adding a city or nearby landmark.',
    );
  }

  const agreeMeters = Number(
    process.env.GEOCODE_AGREE_METERS ?? env.GEOCODE_AGREE_METERS,
  );
  const minConfidence = Number(
    process.env.GEOCODE_MIN_CONFIDENCE ?? env.GEOCODE_MIN_CONFIDENCE,
  );

  let out;
  if (results.length === 1) {
    out = {
      ...results[0],
      check: 'SINGLE_SOURCE',
      distanceM: null,
    };
  } else {
    const [a, b] = results;
    const distanceM = haversineMeters(a, b);
    if (distanceM <= agreeMeters) {
      out = {
        ...a,
        check: 'AGREED',
        distanceM: Math.round(distanceM),
      };
    } else {
      const confident = results.find(
        (r) => r.confidence != null && r.confidence >= minConfidence,
      );
      if (!confident) {
        throw new HttpError(
          422,
          'ADDRESS_AMBIGUOUS',
          'Two geocoding providers disagreed on this address. Please enter a more specific address.',
          {
            candidates: results.map((r) => ({
              provider: r.provider,
              displayName: r.displayName,
            })),
          },
        );
      }
      out = {
        ...confident,
        check: 'DISAGREED',
        distanceM: Math.round(distanceM),
      };
    }
  }

  saveCache.set(norm, out);
  return out;
}

export async function geocodeOne(address) {
  const norm = normalizeAddress(address);
  if (oneCache.has(norm)) {
    return oneCache.get(norm);
  }

  const providers = getActiveProviders();
  if (providers.length === 0) {
    throw new HttpError(
      503,
      'GEOCODER_UNAVAILABLE',
      'No geocoding providers are configured.',
    );
  }

  let anyError = false;
  for (const provider of providers) {
    try {
      const res = await provider.geocode(address, { timeoutMs: 5000 });
      if (res) {
        const out = {
          provider: res.provider,
          lat: res.lat,
          lng: res.lng,
          displayName: res.displayName,
        };
        oneCache.set(norm, out);
        return out;
      }
    } catch {
      anyError = true;
    }
  }

  if (anyError) {
    throw new HttpError(
      503,
      'GEOCODER_UNAVAILABLE',
      'Address geocoding service is temporarily unavailable. Please try again shortly.',
    );
  }

  throw new HttpError(
    422,
    'ADDRESS_NOT_FOUND',
    'Could not locate that address. Try adding a city or nearby landmark.',
  );
}

export function clearGeocodeCache() {
  saveCache.clear();
  oneCache.clear();
  nominatimProvider.reset();
  geoapifyProvider.reset();
}
