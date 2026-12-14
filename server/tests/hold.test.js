import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { app } from '../src/app.js';
import { Booking } from '../src/models/Booking.js';
import { createTurf, createUser, dateInZone } from './helpers.js';

describe('5-minute slot hold lifecycle', () => {
  it('blocks other users while held, allows 1 winner among 20 parallel holds, and supports confirm', async () => {
    const owner = await createUser();
    const turf = await createTurf(owner.user.id);
    const date = dateInZone(4);

    const racers = await Promise.all(
      Array.from({ length: 20 }, () => createUser()),
    );

    const holdResults = await Promise.all(
      racers.map((u) =>
        request(app)
          .post('/api/bookings/hold')
          .set('Authorization', `Bearer ${u.token}`)
          .send({ turfId: turf._id.toString(), date, startTime: '18:00' }),
      ),
    );

    const winners = holdResults.filter((r) => r.status === 201);
    const losers = holdResults.filter((r) => r.status === 409);
    expect(winners).toHaveLength(1);
    expect(losers).toHaveLength(19);

    const winnerIdx = holdResults.findIndex((r) => r.status === 201);
    const winnerUser = racers[winnerIdx];
    const otherUser = racers[(winnerIdx + 1) % racers.length];
    const holdId = winners[0].body.booking._id;

    // Slots endpoint shows HELD_BY_YOU for holder and HELD for other users.
    const holderSlots = await request(app)
      .get(`/api/turfs/${turf._id}/slots?date=${date}`)
      .set('Authorization', `Bearer ${winnerUser.token}`);
    const holderTarget = holderSlots.body.slots.find(
      (s) => s.startTime === '18:00',
    );
    expect(holderTarget.status).toBe('HELD_BY_YOU');
    expect(holderTarget.holdExpiresAt).toBeDefined();

    const otherSlots = await request(app)
      .get(`/api/turfs/${turf._id}/slots?date=${date}`)
      .set('Authorization', `Bearer ${otherUser.token}`);
    const otherTarget = otherSlots.body.slots.find(
      (s) => s.startTime === '18:00',
    );
    expect(otherTarget.status).toBe('HELD');
    expect(otherTarget.holdExpiresAt).toBeUndefined();

    // Another user trying to confirm someone else's hold gets 404.
    const stealConfirm = await request(app)
      .post(`/api/bookings/${holdId}/confirm`)
      .set('Authorization', `Bearer ${otherUser.token}`)
      .send({});
    expect(stealConfirm.status).toBe(404);

    // Holder confirms hold -> 200 CONFIRMED.
    const confirmRes = await request(app)
      .post(`/api/bookings/${holdId}/confirm`)
      .set('Authorization', `Bearer ${winnerUser.token}`)
      .send({});
    expect(confirmRes.status).toBe(200);
    expect(confirmRes.body.booking.status).toBe('CONFIRMED');

    // Double confirm is rejected cleanly.
    const secondConfirm = await request(app)
      .post(`/api/bookings/${holdId}/confirm`)
      .set('Authorization', `Bearer ${winnerUser.token}`)
      .send({});
    expect(secondConfirm.status).toBe(409);

    // Confirmed hold can be cancelled via standard refund path.
    const cancelRes = await request(app)
      .post(`/api/bookings/${holdId}/cancel`)
      .set('Authorization', `Bearer ${winnerUser.token}`)
      .send({});
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.booking.status).toBe('CANCELLED');
  });

  it('expires stale holds lazily so another user can take the slot and old confirm gets HOLD_EXPIRED', async () => {
    const owner = await createUser();
    const user1 = await createUser();
    const user2 = await createUser();
    const turf = await createTurf(owner.user.id);
    const date = dateInZone(5);

    const holdRes = await request(app)
      .post('/api/bookings/hold')
      .set('Authorization', `Bearer ${user1.token}`)
      .send({ turfId: turf._id.toString(), date, startTime: '17:00' });
    expect(holdRes.status).toBe(201);
    const holdId = holdRes.body.booking._id;

    // Move holdExpiresAt into the past to simulate expiry without waiting 5 minutes.
    await Booking.updateOne(
      { _id: holdId },
      { $set: { holdExpiresAt: new Date(Date.now() - 60_000) } },
    );

    // User 1 tries to confirm expired hold -> 409 HOLD_EXPIRED and row flipped to EXPIRED.
    const expiredConfirm = await request(app)
      .post(`/api/bookings/${holdId}/confirm`)
      .set('Authorization', `Bearer ${user1.token}`)
      .send({});
    expect(expiredConfirm.status).toBe(409);
    expect(expiredConfirm.body.error.code).toBe('HOLD_EXPIRED');

    const staleRow = await Booking.findById(holdId).lean();
    expect(staleRow.status).toBe('EXPIRED');
    expect(staleRow.isActive).toBe(false);

    // User 2 can now hold the same slot.
    const user2Hold = await request(app)
      .post('/api/bookings/hold')
      .set('Authorization', `Bearer ${user2.token}`)
      .send({ turfId: turf._id.toString(), date, startTime: '17:00' });
    expect(user2Hold.status).toBe(201);
  });

  it('rejects confirm after release and rejects 4th simultaneous hold with 429 TOO_MANY_HOLDS', async () => {
    const owner = await createUser();
    const player = await createUser();
    const turf = await createTurf(owner.user.id);
    const date = dateInZone(5);

    const h1 = await request(app)
      .post('/api/bookings/hold')
      .set('Authorization', `Bearer ${player.token}`)
      .send({ turfId: turf._id.toString(), date, startTime: '09:00' });
    const h2 = await request(app)
      .post('/api/bookings/hold')
      .set('Authorization', `Bearer ${player.token}`)
      .send({ turfId: turf._id.toString(), date, startTime: '10:00' });
    const h3 = await request(app)
      .post('/api/bookings/hold')
      .set('Authorization', `Bearer ${player.token}`)
      .send({ turfId: turf._id.toString(), date, startTime: '11:00' });
    expect([h1.status, h2.status, h3.status]).toEqual([201, 201, 201]);

    const h4 = await request(app)
      .post('/api/bookings/hold')
      .set('Authorization', `Bearer ${player.token}`)
      .send({ turfId: turf._id.toString(), date, startTime: '12:00' });
    expect(h4.status).toBe(429);
    expect(h4.body.error.code).toBe('TOO_MANY_HOLDS');

    // Release h1, then confirm fails and 12:00 hold now succeeds.
    const rel = await request(app)
      .post(`/api/bookings/${h1.body.booking._id}/release`)
      .set('Authorization', `Bearer ${player.token}`)
      .send({});
    expect(rel.status).toBe(200);
    expect(rel.body.booking.status).toBe('EXPIRED');

    const confirmReleased = await request(app)
      .post(`/api/bookings/${h1.body.booking._id}/confirm`)
      .set('Authorization', `Bearer ${player.token}`)
      .send({});
    expect(confirmReleased.status).toBe(409);

    const h4AfterRelease = await request(app)
      .post('/api/bookings/hold')
      .set('Authorization', `Bearer ${player.token}`)
      .send({ turfId: turf._id.toString(), date, startTime: '12:00' });
    expect(h4AfterRelease.status).toBe(201);
  });

  it('allows holding via fake Date clock advance without modifying DB directly', async () => {
    const owner = await createUser();
    const user1 = await createUser();
    const user2 = await createUser();
    const turf = await createTurf(owner.user.id);
    const baseNow = new Date('2026-12-20T05:00:00.000Z'); // 10:30 IST
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(baseNow);

    const holdRes = await request(app)
      .post('/api/bookings/hold')
      .set('Authorization', `Bearer ${user1.token}`)
      .send({
        turfId: turf._id.toString(),
        date: '2026-12-22',
        startTime: '18:00',
      });
    expect(holdRes.status).toBe(201);

    // Advance Date by 6 minutes (past 5-minute hold).
    vi.setSystemTime(new Date(baseNow.getTime() + 6 * 60_000));

    const user2Hold = await request(app)
      .post('/api/bookings/hold')
      .set('Authorization', `Bearer ${user2.token}`)
      .send({
        turfId: turf._id.toString(),
        date: '2026-12-22',
        startTime: '18:00',
      });
    expect(user2Hold.status).toBe(201);

    const oldConfirm = await request(app)
      .post(`/api/bookings/${holdRes.body.booking._id}/confirm`)
      .set('Authorization', `Bearer ${user1.token}`)
      .send({});
    expect(oldConfirm.status).toBe(409);
    expect(oldConfirm.body.error.code).toBe('HOLD_EXPIRED');
  });
});
