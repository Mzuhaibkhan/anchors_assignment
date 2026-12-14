import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { app } from '../src/app.js';
import { Turf } from '../src/models/Turf.js';
import { bookSlot, createTurf, createUser } from './helpers.js';

describe('cancel quote and atomic cancel endpoints', () => {
  it('computes and stores EARLY_CANCEL, RAIN_CHECK, and LATE_CANCEL refunds end to end', async () => {
    const owner = await createUser();
    const player = await createUser();
    const turf = await createTurf(owner.user.id, { pricePerHourPaise: 200000 });

    // Fix time at 2026-12-20 08:00 IST (02:30 UTC)
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-20T02:30:00.000Z'));

    // 1. EARLY_CANCEL: 2026-12-22 10:00 IST (>48h away) -> 100%
    const bEarly = await bookSlot({
      token: player.token,
      turfId: turf._id,
      date: '2026-12-22',
      startTime: '10:00',
    });
    expect(bEarly.status).toBe(201);

    const qEarly = await request(app)
      .get(`/api/bookings/${bEarly.body.booking._id}/cancel-quote`)
      .set('Authorization', `Bearer ${player.token}`);
    expect(qEarly.status).toBe(200);
    expect(qEarly.body.percent).toBe(100);
    expect(qEarly.body.amountPaise).toBe(200000);
    expect(qEarly.body.reason).toBe('EARLY_CANCEL');

    const cEarly = await request(app)
      .post(`/api/bookings/${bEarly.body.booking._id}/cancel`)
      .set('Authorization', `Bearer ${player.token}`)
      .send({ expectedAmountPaise: qEarly.body.amountPaise });
    expect(cEarly.status).toBe(200);
    expect(cEarly.body.booking.status).toBe('CANCELLED');
    expect(cEarly.body.booking.isActive).toBe(false);
    expect(cEarly.body.booking.refund).toMatchObject({
      amountPaise: 200000,
      percent: 100,
      reason: 'EARLY_CANCEL',
      rainSource: 'not_needed',
    });

    // 2. RAIN_CHECK: <24h away, hour 18:00 has 75% mock rain -> 100%
    const bRain = await bookSlot({
      token: player.token,
      turfId: turf._id,
      date: '2026-12-20',
      startTime: '18:00',
    });
    expect(bRain.status).toBe(201);

    const qRain = await request(app)
      .get(`/api/bookings/${bRain.body.booking._id}/cancel-quote`)
      .set('Authorization', `Bearer ${player.token}`);
    expect(qRain.status).toBe(200);
    expect(qRain.body.percent).toBe(100);
    expect(qRain.body.reason).toBe('RAIN_CHECK');
    expect(qRain.body.rainChanceUsed).toBe(75);

    const cRain = await request(app)
      .post(`/api/bookings/${bRain.body.booking._id}/cancel`)
      .set('Authorization', `Bearer ${player.token}`)
      .send({ expectedAmountPaise: qRain.body.amountPaise });
    expect(cRain.status).toBe(200);
    expect(cRain.body.booking.refund.reason).toBe('RAIN_CHECK');
    expect(cRain.body.booking.refund.amountPaise).toBe(200000);

    // 3. LATE_CANCEL: <24h away, hour 14:00 has 30% mock rain -> 50%
    const bDry = await bookSlot({
      token: player.token,
      turfId: turf._id,
      date: '2026-12-20',
      startTime: '14:00',
    });
    expect(bDry.status).toBe(201);

    const qDry = await request(app)
      .get(`/api/bookings/${bDry.body.booking._id}/cancel-quote`)
      .set('Authorization', `Bearer ${player.token}`);
    expect(qDry.status).toBe(200);
    expect(qDry.body.percent).toBe(50);
    expect(qDry.body.amountPaise).toBe(100000);
    expect(qDry.body.reason).toBe('LATE_CANCEL');
  });

  it('rejects double cancel, handles parallel cancels atomically, and enforces QUOTE_CHANGED / SLOT_STARTED / price snapshot / 404 isolation', async () => {
    const owner = await createUser();
    const player = await createUser();
    const intruder = await createUser();
    const turf = await createTurf(owner.user.id, { pricePerHourPaise: 160000 });

    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-20T02:30:00.000Z')); // 08:00 IST

    const b = await bookSlot({
      token: player.token,
      turfId: turf._id,
      date: '2026-12-20',
      startTime: '15:00',
    });
    const bookingId = b.body.booking._id;

    // Owner updates turf price after booking -> refund must still use 160000 snapshot.
    await Turf.updateOne({ _id: turf._id }, { $set: { pricePerHourPaise: 300000 } });

    const quote = await request(app)
      .get(`/api/bookings/${bookingId}/cancel-quote`)
      .set('Authorization', `Bearer ${player.token}`);
    expect(quote.body.amountPaise).toBe(80000); // 50% of 160000

    // Intruder quote & cancel -> 404.
    const intruderQuote = await request(app)
      .get(`/api/bookings/${bookingId}/cancel-quote`)
      .set('Authorization', `Bearer ${intruder.token}`);
    expect(intruderQuote.status).toBe(404);

    const intruderCancel = await request(app)
      .post(`/api/bookings/${bookingId}/cancel`)
      .set('Authorization', `Bearer ${intruder.token}`)
      .send({});
    expect(intruderCancel.status).toBe(404);

    // Mismatched expectedAmountPaise -> 409 QUOTE_CHANGED.
    const mismatch = await request(app)
      .post(`/api/bookings/${bookingId}/cancel`)
      .set('Authorization', `Bearer ${player.token}`)
      .send({ expectedAmountPaise: 160000 });
    expect(mismatch.status).toBe(409);
    expect(mismatch.body.error.code).toBe('QUOTE_CHANGED');
    expect(mismatch.body.error.details.quote.amountPaise).toBe(80000);

    // Parallel cancels -> one 200, one 409 NOT_CANCELLABLE.
    const [r1, r2] = await Promise.all([
      request(app)
        .post(`/api/bookings/${bookingId}/cancel`)
        .set('Authorization', `Bearer ${player.token}`)
        .send({ expectedAmountPaise: 80000 }),
      request(app)
        .post(`/api/bookings/${bookingId}/cancel`)
        .set('Authorization', `Bearer ${player.token}`)
        .send({ expectedAmountPaise: 80000 }),
    ]);
    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([200, 409]);

    // Second sequential cancel -> 409 NOT_CANCELLABLE.
    const third = await request(app)
      .post(`/api/bookings/${bookingId}/cancel`)
      .set('Authorization', `Bearer ${player.token}`)
      .send({});
    expect(third.status).toBe(409);
    expect(third.body.error.code).toBe('NOT_CANCELLABLE');

    // Book another slot and advance past start time -> 409 SLOT_STARTED.
    const b2 = await bookSlot({
      token: player.token,
      turfId: turf._id,
      date: '2026-12-20',
      startTime: '11:00',
    });
    expect(b2.status).toBe(201);

    vi.setSystemTime(new Date('2026-12-20T05:30:00.000Z')); // exactly 11:00 IST
    const startedQuote = await request(app)
      .get(`/api/bookings/${b2.body.booking._id}/cancel-quote`)
      .set('Authorization', `Bearer ${player.token}`);
    expect(startedQuote.status).toBe(409);
    expect(startedQuote.body.error.code).toBe('SLOT_STARTED');

    const startedCancel = await request(app)
      .post(`/api/bookings/${b2.body.booking._id}/cancel`)
      .set('Authorization', `Bearer ${player.token}`)
      .send({});
    expect(startedCancel.status).toBe(409);
    expect(startedCancel.body.error.code).toBe('SLOT_STARTED');
  });
});
