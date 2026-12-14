import { z } from 'zod';
import { env } from '../../../config/env.js';

const nominatimItemSchema = z.object({
  lat: z.coerce.number().finite().min(-90).max(90),
  lon: z.coerce.number().finite().min(-180).max(180),
  display_name: z.string().min(1),
});

let throttleChain = Promise.resolve();
let lastCallAt = 0;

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

export default {
  name: 'nominatim',
  isEnabled() {
    return true;
  },
  reset() {
    lastCallAt = 0;
  },
  async geocode(address, { timeoutMs = 5000, minIntervalMs } = {}) {
    const effectiveInterval =
      minIntervalMs ??
      ((process.env.NODE_ENV ?? env.NODE_ENV) === 'test' ? 0 : 1100);

    return enqueueThrottled(async () => {
      const params = new URLSearchParams({
        q: address,
        format: 'jsonv2',
        limit: '1',
        addressdetails: '1',
      });
      const countryCodes =
        process.env.GEOCODER_COUNTRY_CODES ?? env.GEOCODER_COUNTRY_CODES;
      if (countryCodes) {
        params.set('countrycodes', countryCodes);
      }

      const url = `https://nominatim.openstreetmap.org/search?${params.toString()}`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await fetch(url, {
          headers: {
            'User-Agent':
              process.env.GEOCODER_USER_AGENT ?? env.GEOCODER_USER_AGENT,
            Accept: 'application/json',
          },
          signal: controller.signal,
        });
        if (!res.ok) {
          const err = new Error(`Nominatim HTTP ${res.status}`);
          err.upstreamStatus = res.status;
          throw err;
        }
        const data = await res.json();
        const list = z.array(nominatimItemSchema).parse(data);
        if (list.length === 0) return null;
        return {
          provider: 'nominatim',
          lat: list[0].lat,
          lng: list[0].lon,
          displayName: list[0].display_name,
        };
      } finally {
        clearTimeout(timer);
      }
    }, effectiveInterval);
  },
};
