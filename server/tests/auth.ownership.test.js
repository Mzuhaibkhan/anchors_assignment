import request from 'supertest';
import jwt from 'jsonwebtoken';
import { describe, expect, it, vi } from 'vitest';
import { app } from '../src/app.js';
import { createTurf, createUser } from './helpers.js';

describe('auth and ownership guards', () => {
  it('enforces signup duplicate email (case-insensitive), login errors, and JWT verification', async () => {
    const s1 = await request(app).post('/api/auth/signup').send({
      name: 'Alice',
      email: 'Alice@Example.com',
      password: 'Password123!',
    });
    expect(s1.status).toBe(201);
    expect(s1.body.user.email).toBe('alice@example.com');
    expect(s1.body.user.passwordHash).toBeUndefined();

    const s2 = await request(app).post('/api/auth/signup').send({
      name: 'Alice Clone',
      email: 'alice@example.com',
      password: 'Password123!',
    });
    expect(s2.status).toBe(409);
    expect(s2.body.error.code).toBe('EMAIL_TAKEN');

    const badPass = await request(app).post('/api/auth/login').send({
      email: 'alice@example.com',
      password: 'WrongPassword!',
    });
    expect(badPass.status).toBe(401);
    expect(badPass.body.error.code).toBe('INVALID_CREDENTIALS');

    const unknownUser = await request(app).post('/api/auth/login').send({
      email: 'nobody@example.com',
      password: 'Password123!',
    });
    expect(unknownUser.status).toBe(401);
    expect(unknownUser.body.error.code).toBe('INVALID_CREDENTIALS');

    const noAuth = await request(app).get('/api/auth/me');
    expect(noAuth.status).toBe(401);
    expect(noAuth.body.error.code).toBe('UNAUTHENTICATED');

    const malformed = await request(app)
      .get('/api/auth/me')
      .set('Authorization', 'Bearer not.a.token');
    expect(malformed.status).toBe(401);
    expect(malformed.body.error.code).toBe('UNAUTHENTICATED');

    const expiredToken = jwt.sign(
      { sub: s1.body.user.id },
      process.env.JWT_SECRET,
      { expiresIn: -10 },
    );
    const expiredRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${expiredToken}`);
    expect(expiredRes.status).toBe(401);
    expect(expiredRes.body.error.code).toBe('TOKEN_EXPIRED');
  });

  it('prevents non-owners from editing or deleting a turf and rejects unknown fields via .strict()', async () => {
    const ownerA = await createUser();
    const userB = await createUser();
    const turf = await createTurf(ownerA.user.id);

    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    const editByB = await request(app)
      .patch(`/api/turfs/${turf._id}`)
      .set('Authorization', `Bearer ${userB.token}`)
      .send({ name: 'Hijacked Turf', address: 'MG Road Bengaluru' });
    expect(editByB.status).toBe(403);
    expect(editByB.body.error.code).toBe('FORBIDDEN');
    expect(fetchSpy).not.toHaveBeenCalled();

    const deleteByB = await request(app)
      .delete(`/api/turfs/${turf._id}`)
      .set('Authorization', `Bearer ${userB.token}`);
    expect(deleteByB.status).toBe(403);

    const unknownOwner = await request(app)
      .patch(`/api/turfs/${turf._id}`)
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({ owner: userB.user.id });
    expect(unknownOwner.status).toBe(400);
    expect(unknownOwner.body.error.code).toBe('VALIDATION_ERROR');

    const unknownBookingFields = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${userB.token}`)
      .send({
        turfId: turf._id.toString(),
        date: '2026-12-25',
        startTime: '10:00',
        pricePaise: 1,
        status: 'CONFIRMED',
      });
    expect(unknownBookingFields.status).toBe(400);
    expect(unknownBookingFields.body.error.code).toBe('VALIDATION_ERROR');

    const badId = await request(app).get('/api/turfs/not-an-object-id');
    expect(badId.status).toBe(400);
    expect(badId.body.error.code).toBe('INVALID_ID');
  });
});
