import { z } from 'zod';
import { env } from '../../../config/env.js';
import { KeyPool } from '../../../utils/keyPool.js';

const geoapifyJsonSchema = z.object({
  results: z.array(
    z.object({
      lat: z.number().finite().min(-90).max(90),
      lon: z.number().finite().min(-180).max(180),
      formatted: z.string().min(1),
      rank: z
        .object({
          confidence: z.number().min(0).max(1).optional(),
        })
        .optional(),
    }),
  ),
});

const keyPool = new KeyPool(() => [
  process.env.GEOAPIFY_API_KEY ?? env.GEOAPIFY_API_KEY,
  process.env.GEOAPIFY_KEYS ?? env.GEOAPIFY_KEYS,
]);

export default {
  name: 'geoapify',
  isEnabled() {
    return keyPool.hasKeys();
  },
  reset() {
    keyPool.reset();
  },
  async geocode(address, { timeoutMs = 5000 } = {}) {
    const deadline = Date.now() + timeoutMs;

    return keyPool.runWithRotation(async (apiKey) => {
      const remainingMs = deadline - Date.now();
      if (remainingMs <= 50) {
        throw new Error('Geoapify timeout exceeded');
      }

      const params = new URLSearchParams({
        text: address,
        format: 'json',
        limit: '1',
        apiKey,
      });
      const countryCodes =
        process.env.GEOCODER_COUNTRY_CODES ?? env.GEOCODER_COUNTRY_CODES;
      if (countryCodes) {
        params.set('filter', `countrycode:${countryCodes}`);
      }

      const url = `https://api.geoapify.com/v1/geocode/search?${params.toString()}`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), remainingMs);
      try {
        const res = await fetch(url, {
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        });
        if (!res.ok) {
          const err = new Error(`Geoapify HTTP ${res.status}`);
          err.upstreamStatus = res.status;
          throw err;
        }
        const json = await res.json();
        const parsed = geoapifyJsonSchema.parse(json);
        if (parsed.results.length === 0) return null;
        const first = parsed.results[0];
        return {
          provider: 'geoapify',
          lat: first.lat,
          lng: first.lon,
          displayName: first.formatted,
          confidence: first.rank?.confidence ?? null,
        };
      } finally {
        clearTimeout(timer);
      }
    });
  },
};
