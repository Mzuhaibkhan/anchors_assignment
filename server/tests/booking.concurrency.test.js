import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { app } from '../src/app.js';
import { Booking } from '../src/models/Booking.js';
import { bookSlot, createTurf, createUser, dateInZone } from './helpers.js';

describe('booking concurrency and slot rules', () => {
  it('allows exactly 1 winner out of 20 parallel bookings by the same user', async () => {
    const owner = await createUser({ email: 'owner-conc@test.local' });
    const player = await createUser({ email: 'player-conc@test.local' });
    const turf = await createTurf(owner.user.id);
    const date = dateInZone(4);

    const results = await Promise.all(
      Array.from({ length: 20 }, () =>
        bookSlot({
          token: player.token,
          turfId: turf._id,
          date,
          startTime: '18:00',
        }),
      ),
    );

    const created = results.filter((r) => r.status === 201);
    const conflicts = results.filter(
      (r) => r.status === 409 && r.body.error?.code === 'SLOT_TAKEN',
    );

    expect(created).toHaveLength(1);
    expect(conflicts).toHaveLength(19);

    const activeCount = await Booking.countDocuments({
      turf: turf._id,
      date,
      isActive: true,
    });
    expect(activeCount).toBe(1);
  });

  it('allows exactly 1 winner out of 20 parallel bookings by 20 distinct users', async () => {
    const owner = await createUser({ email: 'owner-20u@test.local' });
    const turf = await createTurf(owner.user.id);
    const date = dateInZone(5);

    const users = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        createUser({ email: `racer${i}@test.local` }),
      ),
    );

    const results = await Promise.all(
      users.map((u) =>
        bookSlot({
          token: u.token,
          turfId: turf._id,
          date,
          startTime: '19:00',
        }),
      ),
    );

    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(
      results.filter(
        (r) => r.status === 409 && r.body.error?.code === 'SLOT_TAKEN',
      ),
    ).toHaveLength(19);

    const activeCount = await Booking.countDocuments({
      turf: turf._id,
      date,
      isActive: true,
    });
    expect(activeCount).toBe(1);
  });

  it('allows rebooking a slot after cancellation and allows parallel bookings of distinct slots', async () => {
    const owner = await createUser();
    const player1 = await createUser();
    const player2 = await createUser();
    const turf = await createTurf(owner.user.id);
    const date = dateInZone(6);

    const first = await bookSlot({
      token: player1.token,
      turfId: turf._id,
      date,
      startTime: '10:00',
    });
    expect(first.status).toBe(201);

    const cancelRes = await request(app)
      .post(`/api/bookings/${first.body.booking._id}/cancel`)
      .set('Authorization', `Bearer ${player1.token}`)
      .send({});
    expect(cancelRes.status).toBe(200);

    const rebook = await bookSlot({
      token: player2.token,
      turfId: turf._id,
      date,
      startTime: '10:00',
    });
    expect(rebook.status).toBe(201);

    const multi = await Promise.all(
      ['12:00', '13:00', '14:00', '15:00'].map((startTime) =>
        bookSlot({
          token: player2.token,
          turfId: turf._id,
          date,
          startTime,
        }),
      ),
    );
    expect(multi.every((r) => r.status === 201)).toBe(true);
  });

  it('rejects invalid slots with 422 INVALID_SLOT and exact details.reason', async () => {
    const owner = await createUser();
    const player = await createUser();
    const turf = await createTurf(owner.user.id, {
      openTime: '08:00',
      closeTime: '20:00',
    });
    const validDate = dateInZone(3);
    const pastDate = dateInZone(-1);
    const tooFarDate = dateInZone(31);

    const notOnHour = await bookSlot({
      token: player.token,
      turfId: turf._id,
      date: validDate,
      startTime: '10:30',
    });
    expect(notOnHour.status).toBe(422);
    expect(notOnHour.body.error.code).toBe('INVALID_SLOT');
    expect(notOnHour.body.error.details.reason).toBe('NOT_ON_HOUR');

    const outsideHours = await bookSlot({
      token: player.token,
      turfId: turf._id,
      date: validDate,
      startTime: '21:00',
    });
    expect(outsideHours.status).toBe(422);
    expect(outsideHours.body.error.details.reason).toBe('OUTSIDE_HOURS');

    const inPast = await bookSlot({
      token: player.token,
      turfId: turf._id,
      date: pastDate,
      startTime: '10:00',
    });
    expect(inPast.status).toBe(422);
    expect(inPast.body.error.details.reason).toBe('IN_PAST');

    const tooFar = await bookSlot({
      token: player.token,
      turfId: turf._id,
      date: tooFarDate,
      startTime: '10:00',
    });
    expect(tooFar.status).toBe(422);
    expect(tooFar.body.error.details.reason).toBe('TOO_FAR_AHEAD');
  });
});
