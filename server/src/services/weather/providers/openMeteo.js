import { z } from 'zod';
import { env } from '../../../config/env.js';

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

export default {
  name: 'open-meteo',
  isEnabled() {
    return true;
  },
  async fetchHourly({ lat, lng, timeoutMs }) {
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
  },
};
