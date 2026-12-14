import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  MONGODB_URI: z.string().min(1, 'MONGODB_URI is required'),
  JWT_SECRET: z
    .string()
    .min(32, 'JWT_SECRET must be at least 32 characters long'),
  JWT_EXPIRES_IN: z.string().min(1).default('7d'),
  BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(15).default(10),
  CLIENT_ORIGIN: z.string().min(1).default('http://localhost:5173'),
  GEOCODER_USER_AGENT: z
    .string()
    .min(1)
    .default('TurfUp/1.0 (contact@turfup.local)'),
  GEOCODER_COUNTRY_CODES: z.string().default('in'),
  GEOAPIFY_API_KEY: z.string().optional().default(''),
  WEATHER_BASE_URL: z
    .string()
    .url()
    .default('https://api.open-meteo.com/v1/forecast'),
  WEATHER_MODE: z.enum(['live', 'mock']).default('live'),
  WEATHER_TIMEOUT_MS: z.coerce.number().int().positive().default(2500),
  WEATHER_CACHE_TTL_MIN: z.coerce.number().positive().default(30),
  WEATHER_STALE_MAX_HOURS: z.coerce.number().positive().default(6),
  RAIN_THRESHOLD: z.coerce.number().min(0).max(100).default(60),
  HOLD_MINUTES: z.coerce.number().positive().default(5),
  MAX_ADVANCE_DAYS: z.coerce.number().int().positive().default(30),
  MAX_ACTIVE_HOLDS_PER_USER: z.coerce.number().int().positive().default(3),
  DEFAULT_TIMEZONE: z.string().min(1).default('Asia/Kolkata'),
});

export function parseEnv(raw = process.env) {
  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid server configuration: ${details}`);
  }

  const data = parsed.data;
  const clientOrigins = data.CLIENT_ORIGIN.split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  return {
    ...data,
    clientOrigins,
  };
}

export const env = parseEnv(process.env);
