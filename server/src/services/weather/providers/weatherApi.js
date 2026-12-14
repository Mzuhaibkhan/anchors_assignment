import { z } from 'zod';
import { env } from '../../../config/env.js';
import { KeyPool } from '../../../utils/keyPool.js';

const weatherApiSchema = z.object({
  forecast: z.object({
    forecastday: z.array(
      z.object({
        hour: z.array(
          z.object({
            time: z.string().regex(/^\d{4}-\d{2}-\d{2} \d{2}:00$/),
            chance_of_rain: z.number().int().min(0).max(100),
          }),
        ),
      }),
    ),
  }),
});

const keyPool = new KeyPool(() => [
  process.env.WEATHERAPI_KEY ?? env.WEATHERAPI_KEY,
  process.env.WEATHERAPI_KEYS ?? env.WEATHERAPI_KEYS,
]);

export default {
  name: 'weatherapi',
  isEnabled() {
    return keyPool.hasKeys();
  },
  resetKeys() {
    keyPool.reset();
  },
  async fetchHourly({ lat, lng, timeoutMs }) {
    const baseUrl = (
      process.env.WEATHERAPI_BASE_URL || env.WEATHERAPI_BASE_URL
    ).replace(/\/+$/, '');
    const deadline = Date.now() + timeoutMs;

    return keyPool.runWithRotation(async (apiKey) => {
      const remainingMs = deadline - Date.now();
      if (remainingMs <= 50) {
        throw new Error('WeatherAPI budget exceeded');
      }

      const params = new URLSearchParams({
        key: apiKey,
        q: `${lat},${lng}`,
        days: '3',
        aqi: 'no',
        alerts: 'no',
      });
      const url = `${baseUrl}/forecast.json?${params.toString()}`;

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), remainingMs);
      try {
        const res = await fetch(url, { signal: controller.signal });
        if (!res.ok) {
          const err = new Error(`WeatherAPI HTTP ${res.status}`);
          err.upstreamStatus = res.status;
          throw err;
        }

        const json = await res.json();
        const parsed = weatherApiSchema.parse(json);

        const hourly = new Map();
        for (const day of parsed.forecast.forecastday) {
          for (const hour of day.hour) {
            const isoKey = hour.time.replace(' ', 'T');
            hourly.set(isoKey, hour.chance_of_rain);
          }
        }
        return hourly;
      } finally {
        clearTimeout(timer);
      }
    });
  },
};
