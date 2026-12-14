import 'dotenv/config';
import { z } from 'zod';

const weatherProviderNameSchema = z.enum(['open-meteo', 'weatherapi']);
const geocodeProviderNameSchema = z.enum(['geoapify', 'nominatim']);

function parseProviderList(raw, itemSchema) {
  const list = raw
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (list.length === 0) {
    throw new Error('Provider list cannot be empty');
  }
  return list.map((item) => itemSchema.parse(item));
}

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  MONGODB_URI: z.string().min(1, 'MONGODB_URI is required'),
  JWT_SECRET: z
    .string()
    .min(32, 'JWT_SECRET must be at least 32 characters long'),
  JWT_EXPIRES_IN: z.string().min(1).default('7d'),
  BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(15).default(10),
  CLERK_SECRET_KEY: z.string().optional().default(''),
  CLERK_PUBLISHABLE_KEY: z.string().optional().default(''),
  CLERK_AUTHORIZED_PARTIES: z.string().optional().default(''),
  CLIENT_ORIGIN: z.string().min(1).default('http://localhost:5173'),
  GEOCODER_USER_AGENT: z
    .string()
    .min(1)
    .default('TurfUp/1.0 (contact@turfup.local)'),
  GEOCODER_COUNTRY_CODES: z.string().default('in'),
  GEOCODE_PROVIDERS: z.string().default('geoapify,nominatim'),
  GEOAPIFY_API_KEY: z.string().optional().default(''),
  GEOAPIFY_KEYS: z.string().optional().default(''),
  GEOCODE_AGREE_METERS: z.coerce.number().positive().default(500),
  GEOCODE_MIN_CONFIDENCE: z.coerce.number().min(0).max(1).default(0.8),
  WEATHER_BASE_URL: z
    .string()
    .url()
    .default('https://api.open-meteo.com/v1/forecast'),
  WEATHER_PROVIDERS: z.string().default('open-meteo,weatherapi'),
  WEATHERAPI_KEY: z.string().optional().default(''),
  WEATHERAPI_KEYS: z.string().optional().default(''),
  WEATHERAPI_BASE_URL: z
    .string()
    .url()
    .default('https://api.weatherapi.com/v1'),
  WEATHER_MODE: z.enum(['live', 'mock']).default('live'),
  WEATHER_TIMEOUT_MS: z.coerce.number().int().positive().default(2500),
  WEATHER_TOTAL_BUDGET_MS: z.coerce.number().int().positive().default(4000),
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

  const weatherProviders = parseProviderList(
    data.WEATHER_PROVIDERS,
    weatherProviderNameSchema,
  );
  const geocodeProviders = parseProviderList(
    data.GEOCODE_PROVIDERS,
    geocodeProviderNameSchema,
  );

  return {
    ...data,
    clientOrigins,
    weatherProviders,
    geocodeProviders,
  };
}

export const env = parseEnv(process.env);
