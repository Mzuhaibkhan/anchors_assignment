import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { app } from '../src/app.js';
import { Booking } from '../src/models/Booking.js';
import { Turf } from '../src/models/Turf.js';
import { bookSlot, createTurf, createUser, dateInZone } from './helpers.js';

describe('booking concurrency, DST slotStart, overlaps, and post-insert re-check', () => {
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

  it('allows one user to book overlapping hours at two different turfs while still enforcing per-user hold cap', async () => {
    const owner = await createUser();
    const player = await createUser();
    const turf1 = await createTurf(owner.user.id, { name: 'Turf North' });
    const turf2 = await createTurf(owner.user.id, { name: 'Turf South' });
    const date = dateInZone(4);

    const b1 = await bookSlot({
      token: player.token,
      turfId: turf1._id,
      date,
      startTime: '18:00',
    });
    const b2 = await bookSlot({
      token: player.token,
      turfId: turf2._id,
      date,
      startTime: '18:00',
    });
    expect(b1.status).toBe(201);
    expect(b2.status).toBe(201);

    // Per-user hold cap of 3 still holds across turfs.
    const h1 = await request(app)
      .post('/api/bookings/hold')
      .set('Authorization', `Bearer ${player.token}`)
      .send({ turfId: turf1._id.toString(), date, startTime: '09:00' });
    const h2 = await request(app)
      .post('/api/bookings/hold')
      .set('Authorization', `Bearer ${player.token}`)
      .send({ turfId: turf2._id.toString(), date, startTime: '09:00' });
    const h3 = await request(app)
      .post('/api/bookings/hold')
      .set('Authorization', `Bearer ${player.token}`)
      .send({ turfId: turf1._id.toString(), date, startTime: '10:00' });
    const h4 = await request(app)
      .post('/api/bookings/hold')
      .set('Authorization', `Bearer ${player.token}`)
      .send({ turfId: turf2._id.toString(), date, startTime: '10:00' });
    expect([h1.status, h2.status, h3.status, h4.status]).toEqual([
      201, 201, 201, 429,
    ]);
  });

  it('handles DST AMBIGUOUS_LOCAL_TIME and disambiguates via slotStart in Europe/London', async () => {
    const owner = await createUser();
    const player = await createUser();
    const londonTurf = await createTurf(owner.user.id, {
      timezone: 'Europe/London',
      openTime: '00:00',
      closeTime: '24:00',
    });

    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-24T12:00:00.000Z'));

    const ambiguous = await bookSlot({
      token: player.token,
      turfId: londonTurf._id,
      date: '2026-10-25',
      startTime: '01:00',
    });
    expect(ambiguous.status).toBe(422);
    expect(ambiguous.body.error.code).toBe('INVALID_SLOT');
    expect(ambiguous.body.error.details.reason).toBe('AMBIGUOUS_LOCAL_TIME');
    expect(ambiguous.body.error.details.options).toHaveLength(2);

    const [firstInstant, secondInstant] =
      ambiguous.body.error.details.options;

    // Booking via slotStart succeeds and leaves the second occurrence FREE.
    const bookFirst = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${player.token}`)
      .send({
        turfId: londonTurf._id.toString(),
        date: '2026-10-25',
        slotStart: firstInstant,
      });
    expect(bookFirst.status).toBe(201);

    const slotsRes = await request(app).get(
      `/api/turfs/${londonTurf._id}/slots?date=2026-10-25`,
    );
    const s1 = slotsRes.body.slots.find((s) => s.start === firstInstant);
    const s2 = slotsRes.body.slots.find((s) => s.start === secondInstant);
    expect(s1.status).toBe('BOOKED');
    expect(s2.status).toBe('FREE');

    // Parallel bookings on the second slotStart still give 1 winner.
    const racers = await Promise.all(
      Array.from({ length: 5 }, () => createUser()),
    );
    const race = await Promise.all(
      racers.map((u) =>
        request(app)
          .post('/api/bookings')
          .set('Authorization', `Bearer ${u.token}`)
          .send({
            turfId: londonTurf._id.toString(),
            date: '2026-10-25',
            slotStart: secondInstant,
          }),
      ),
    );
    expect(race.filter((r) => r.status === 201)).toHaveLength(1);
    expect(race.filter((r) => r.status === 409)).toHaveLength(4);
  });

  it('rolls back inserted booking if turf hours shrink or turf is deactivated mid-request', async () => {
    const owner = await createUser();
    const player = await createUser();
    const turf = await createTurf(owner.user.id, {
      openTime: '06:00',
      closeTime: '22:00',
    });
    const date = dateInZone(4);

    // 1. Simulate hours shrinking between Booking.create and post-insert re-check.
    const origCreate = Booking.create.bind(Booking);
    const spyHours = vi
      .spyOn(Booking, 'create')
      .mockImplementationOnce(async (doc) => {
        const created = await origCreate(doc);
        await Turf.updateOne(
          { _id: turf._id },
          { $set: { closeTime: '18:00' } },
        );
        return created;
      });

    const raceHours = await bookSlot({
      token: player.token,
      turfId: turf._id,
      date,
      startTime: '20:00',
    });
    spyHours.mockRestore();
    expect(raceHours.status).toBe(422);
    expect(raceHours.body.error.details.reason).toBe('OUTSIDE_HOURS');
    expect(
      await Booking.countDocuments({ turf: turf._id, isActive: true }),
    ).toBe(0);

    // 2. Simulate turf soft-delete between Booking.create and post-insert re-check.
    const spyDeactivate = vi
      .spyOn(Booking, 'create')
      .mockImplementationOnce(async (doc) => {
        const created = await origCreate(doc);
        await Turf.updateOne({ _id: turf._id }, { $set: { isActive: false } });
        return created;
      });

    const raceDeactivate = await bookSlot({
      token: player.token,
      turfId: turf._id,
      date,
      startTime: '12:00',
    });
    spyDeactivate.mockRestore();
    expect(raceDeactivate.status).toBe(404);
    expect(
      await Booking.countDocuments({ turf: turf._id, isActive: true }),
    ).toBe(0);
  });
});
