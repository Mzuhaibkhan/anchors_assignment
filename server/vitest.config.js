import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    env: {
      NODE_ENV: 'test',
      WEATHER_MODE: 'mock',
      JWT_SECRET: 'test-jwt-secret-at-least-32-characters-long',
      MONGODB_URI: 'mongodb://127.0.0.1:27017/turfup_test',
      BCRYPT_ROUNDS: '4',
      WEATHER_PROVIDERS: 'open-meteo,weatherapi',
      GEOCODE_PROVIDERS: 'geoapify,nominatim',
      WEATHERAPI_KEY: '',
      WEATHERAPI_KEYS: '',
      GEOAPIFY_API_KEY: '',
      GEOAPIFY_KEYS: '',
      CLERK_SECRET_KEY: '',
      CLERK_PUBLISHABLE_KEY: '',
      CLERK_AUTHORIZED_PARTIES: '',
    },
    setupFiles: ['./tests/setup.js'],
    fileParallelism: false,
    testTimeout: 30000,
    hookTimeout: 60000,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.js'],
    },
  },
});
