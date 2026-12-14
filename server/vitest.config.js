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
