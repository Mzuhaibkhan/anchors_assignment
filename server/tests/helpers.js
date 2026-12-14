import request from 'supertest';
import { DateTime } from 'luxon';
import { app } from '../src/app.js';
import { Turf } from '../src/models/Turf.js';

let counter = 0;

export async function createUser(overrides = {}) {
  counter += 1;
  const payload = {
    name: overrides.name ?? `Test User ${counter}`,
    email: overrides.email ?? `user${counter}@test.local`,
    password: overrides.password ?? 'Password123!',
  };

  const res = await request(app).post('/api/auth/signup').send(payload);
  if (res.status !== 201) {
    throw new Error(`createUser failed: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return res.body;
}

export async function createTurf(ownerId, overrides = {}) {
  counter += 1;
  return Turf.create({
    owner: ownerId,
    name: overrides.name ?? `Test Turf ${counter}`,
    sport: overrides.sport ?? 'Football',
    address: overrides.address ?? '100 Feet Road, Indiranagar, Bengaluru',
    geocodedAddress:
      overrides.geocodedAddress ??
      '100 Feet Road, Indiranagar, Bengaluru, India',
    location: overrides.location ?? {
      type: 'Point',
      coordinates: [77.6408, 12.9716],
    },
    pricePerHourPaise: overrides.pricePerHourPaise ?? 150000,
    openTime: overrides.openTime ?? '06:00',
    closeTime: overrides.closeTime ?? '23:00',
    timezone: overrides.timezone ?? 'Asia/Kolkata',
    isActive: overrides.isActive ?? true,
  });
}

export async function bookSlot({ token, turfId, date, startTime }) {
  return request(app)
    .post('/api/bookings')
    .set('Authorization', `Bearer ${token}`)
    .send({ turfId: turfId.toString(), date, startTime });
}

export function dateInZone(daysFromNow = 5, zone = 'Asia/Kolkata') {
  return DateTime.now().setZone(zone).plus({ days: daysFromNow }).toISODate();
}
