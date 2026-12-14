process.env.NODE_ENV = 'test';
process.env.WEATHER_MODE = 'mock';
process.env.JWT_SECRET =
  process.env.JWT_SECRET || 'test-jwt-secret-at-least-32-characters-long';
process.env.MONGODB_URI =
  process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/turfup_test';
process.env.BCRYPT_ROUNDS = '4';

import { afterAll, afterEach, beforeAll, beforeEach, vi } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { connectDb } from '../src/config/db.js';
import { User } from '../src/models/User.js';
import { Turf } from '../src/models/Turf.js';
import { Booking } from '../src/models/Booking.js';
import { resetWeatherState } from '../src/services/weather.js';
import { clearGeocodeCache } from '../src/services/geocoding.js';

let mongod;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri();
  process.env.MONGODB_URI = uri;
  await connectDb(uri);
});

beforeEach(async () => {
  await Promise.all([
    User.deleteMany({}),
    Turf.deleteMany({}),
    Booking.deleteMany({}),
  ]);
  resetWeatherState();
  clearGeocodeCache();
  process.env.WEATHER_MODE = 'mock';
  delete process.env.WEATHERAPI_KEY;
  delete process.env.WEATHERAPI_KEYS;
  delete process.env.GEOAPIFY_API_KEY;
  delete process.env.GEOAPIFY_KEYS;
  delete process.env.WEATHER_PROVIDERS;
  delete process.env.GEOCODE_PROVIDERS;
  delete process.env.CLERK_SECRET_KEY;
  delete process.env.CLERK_PUBLISHABLE_KEY;
  delete process.env.CLERK_AUTHORIZED_PARTIES;
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

afterAll(async () => {
  await mongoose.connection.close();
  if (mongod) {
    await mongod.stop();
  }
});
