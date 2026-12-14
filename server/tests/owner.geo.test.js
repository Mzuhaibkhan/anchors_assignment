import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { app } from '../src/app.js';
import { Booking } from '../src/models/Booking.js';
import { Turf } from '../src/models/Turf.js';
import { bookSlot, createTurf, createUser, dateInZone } from './helpers.js';

describe('owner analytics, near-me geoNear, geocoding, and turf guards', () => {
  it('computes exact owner summary gross, refunded, net across kept, early cancel, and late cancel without leaking other owners', async () => {
    const ownerA = await createUser();
    const ownerB = await createUser();
    const player = await createUser();

    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-20T02:30:00.000Z')); // 08:00 IST

    const turfA = await createTurf(ownerA.user.id, {
      pricePerHourPaise: 100000,
    });
    const turfB = await createTurf(ownerB.user.id, {
      pricePerHourPaise: 500000,
    });

    // 1. Kept booking (100000 gross, 0 refund, 100000 net)
    const kept = await bookSlot({
      token: player.token,
      turfId: turfA._id,
      date: '2026-12-21',
      startTime: '18:00',
    });
    expect(kept.status).toBe(201);

    // 2. Early cancel (>24h away -> 100000 gross, 100000 refund, 0 net)
    const early = await bookSlot({
      token: player.token,
      turfId: turfA._id,
      date: '2026-12-22',
      startTime: '18:00',
    });
    await request(app)
      .post(`/api/bookings/${early.body.booking._id}/cancel`)
      .set('Authorization', `Bearer ${player.token}`)
      .send({});

    // 3. Late cancel (<24h away, 14:00 dry 30% -> 100000 gross, 50000 refund, 50000 net)
    const late = await bookSlot({
      token: player.token,
      turfId: turfA._id,
      date: '2026-12-20',
      startTime: '14:00',
    });
    await request(app)
      .post(`/api/bookings/${late.body.booking._id}/cancel`)
      .set('Authorization', `Bearer ${player.token}`)
      .send({});

    // Hold (unconfirmed) must never be counted in owner revenue.
    const hold = await request(app)
      .post('/api/bookings/hold')
      .set('Authorization', `Bearer ${player.token}`)
      .send({
        turfId: turfA._id.toString(),
        date: '2026-12-23',
        startTime: '10:00',
      });
    expect(hold.status).toBe(201);

    // Other owner booking must not appear in ownerA's summary or bookings.
    await bookSlot({
      token: player.token,
      turfId: turfB._id,
      date: '2026-12-21',
      startTime: '10:00',
    });

    const summaryA = await request(app)
      .get('/api/owner/summary')
      .set('Authorization', `Bearer ${ownerA.token}`);
    expect(summaryA.status).toBe(200);
    expect(summaryA.body.totals).toEqual({
      confirmedCount: 1,
      cancelledCount: 2,
      grossPaise: 300000,
      refundedPaise: 150000,
      netPaise: 150000,
      selfBookings: {
        count: 0,
        netPaise: 0,
      },
    });
    expect(summaryA.body.turfs).toHaveLength(1);

    const ownerBookings = await request(app)
      .get('/api/owner/bookings')
      .set('Authorization', `Bearer ${ownerA.token}`);
    expect(ownerBookings.status).toBe(200);
    expect(
      ownerBookings.body.items.every(
        (b) => b.turf._id === turfA._id.toString(),
      ),
    ).toBe(true);
  });

  it('sorts turfs nearest first via $geoNear, filters by radius and sport, and validates lat/lng', async () => {
    const owner = await createUser();
    // Origin: Indiranagar (lat 12.9716, lng 77.6408)
    await createTurf(owner.user.id, {
      name: 'Midtown Football',
      sport: 'Football',
      location: { type: 'Point', coordinates: [77.6245, 12.9352] }, // ~4.4 km away
    });
    await createTurf(owner.user.id, {
      name: 'Nearest Football',
      sport: 'Football',
      location: { type: 'Point', coordinates: [77.6418, 12.972] }, // ~0.1 km away
    });
    await createTurf(owner.user.id, {
      name: 'Far Away Cricket',
      sport: 'Cricket',
      location: { type: 'Point', coordinates: [72.8362, 19.0596] }, // Mumbai ~845 km
    });

    const nearRes = await request(app).get(
      '/api/turfs?lat=12.9716&lng=77.6408&radiusKm=25',
    );
    expect(nearRes.status).toBe(200);
    expect(nearRes.body.items.map((t) => t.name)).toEqual([
      'Nearest Football',
      'Midtown Football',
    ]);
    expect(nearRes.body.items[0].distanceKm).toBeLessThan(
      nearRes.body.items[1].distanceKm,
    );

    const sportFiltered = await request(app).get(
      '/api/turfs?lat=12.9716&lng=77.6408&radiusKm=100&sport=Cricket',
    );
    expect(sportFiltered.status).toBe(200);
    expect(sportFiltered.body.items).toHaveLength(0);

    const badLat = await request(app).get('/api/turfs?lat=95&lng=77');
    expect(badLat.status).toBe(400);
    expect(badLat.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('handles server-side geocoding 201, 422 ADDRESS_NOT_FOUND, 503 GEOCODER_UNAVAILABLE, and edit/delete TURF_HAS_BOOKINGS guards', async () => {
    const owner = await createUser();
    const player = await createUser();

    // 422 when Nominatim returns empty array
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => [],
      }),
    );
    const notFoundCreate = await request(app)
      .post('/api/turfs')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        name: 'Ghost Turf',
        sport: 'Football',
        address: 'zzzzzz nowhere xyz123',
        pricePerHourPaise: 100000,
        openTime: '06:00',
        closeTime: '22:00',
      });
    expect(notFoundCreate.status).toBe(422);
    expect(notFoundCreate.body.error.code).toBe('ADDRESS_NOT_FOUND');

    // 503 when Nominatim fails and no fallback key
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: false, status: 503 }),
    );
    const unavailableCreate = await request(app)
      .post('/api/turfs')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        name: 'Offline Geo Turf',
        sport: 'Football',
        address: 'MG Road, Bengaluru',
        pricePerHourPaise: 100000,
        openTime: '06:00',
        closeTime: '22:00',
      });
    expect(unavailableCreate.status).toBe(503);
    expect(unavailableCreate.body.error.code).toBe('GEOCODER_UNAVAILABLE');

    // 201 when Nominatim resolves cleanly
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => [
          {
            lat: '12.9756',
            lon: '77.6066',
            display_name: 'MG Road, Bengaluru, Karnataka, India',
          },
        ],
      }),
    );
    const created = await request(app)
      .post('/api/turfs')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        name: 'MG Road Arena',
        sport: 'Football',
        address: 'MG Road, Bengaluru',
        pricePerHourPaise: 150000,
        openTime: '06:00',
        closeTime: '22:00',
      });
    expect(created.status).toBe(201);
    const turfId = created.body.turf._id;
    expect(created.body.turf.location.coordinates).toEqual([77.6066, 12.9756]);

    // Book 21:00 slot on future date
    const date = dateInZone(3);
    const b = await bookSlot({
      token: player.token,
      turfId,
      date,
      startTime: '21:00',
    });
    expect(b.status).toBe(201);

    // Shrinking closeTime to 20:00 fails with 409 TURF_HAS_BOOKINGS
    const shrinkHours = await request(app)
      .patch(`/api/turfs/${turfId}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ closeTime: '20:00' });
    expect(shrinkHours.status).toBe(409);
    expect(shrinkHours.body.error.code).toBe('TURF_HAS_BOOKINGS');
    expect(shrinkHours.body.error.details.conflictingDates).toContain(date);

    // Deleting turf with future active booking fails with 409 TURF_HAS_BOOKINGS
    const delWithBooking = await request(app)
      .delete(`/api/turfs/${turfId}`)
      .set('Authorization', `Bearer ${owner.token}`);
    expect(delWithBooking.status).toBe(409);
    expect(delWithBooking.body.error.code).toBe('TURF_HAS_BOOKINGS');

    // Cancel booking -> delete now succeeds and hides turf from detail/list
    await request(app)
      .post(`/api/bookings/${b.body.booking._id}/cancel`)
      .set('Authorization', `Bearer ${player.token}`)
      .send({});

    const delOk = await request(app)
      .delete(`/api/turfs/${turfId}`)
      .set('Authorization', `Bearer ${owner.token}`);
    expect(delOk.status).toBe(200);

    const getDeleted = await request(app).get(`/api/turfs/${turfId}`);
    expect(getDeleted.status).toBe(404);
  });

  it('enforces hold-aware hours guard (confirmed blocks, active hold blocks, expired hold allows, widening allows)', async () => {
    const owner = await createUser();
    const player = await createUser();
    const turf = await createTurf(owner.user.id, {
      openTime: '08:00',
      closeTime: '22:00',
    });
    const date = dateInZone(4);

    // 1. Widening hours always succeeds.
    const widen = await request(app)
      .patch(`/api/turfs/${turf._id}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ openTime: '06:00', closeTime: '24:00' });
    expect(widen.status).toBe(200);

    // 2. Active hold at 21:00 blocks shrinking closeTime to 21:00 with details.held.
    const holdRes = await request(app)
      .post('/api/bookings/hold')
      .set('Authorization', `Bearer ${player.token}`)
      .send({ turfId: turf._id.toString(), date, startTime: '21:00' });
    expect(holdRes.status).toBe(201);

    const shrinkWithHold = await request(app)
      .patch(`/api/turfs/${turf._id}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ closeTime: '21:00' });
    expect(shrinkWithHold.status).toBe(409);
    expect(shrinkWithHold.body.error.code).toBe('TURF_HAS_BOOKINGS');
    expect(shrinkWithHold.body.error.details.held).toHaveLength(1);
    expect(shrinkWithHold.body.error.details.confirmed).toHaveLength(0);

    const afterFailedShrink = await Turf.findById(turf._id).lean();
    expect(afterFailedShrink.closeTime).toBe('24:00');

    // 3. Once hold expires (even before sweeper), shrinking hours succeeds.
    await Booking.updateOne(
      { _id: holdRes.body.booking._id },
      { $set: { holdExpiresAt: new Date(Date.now() - 10_000) } },
    );
    const shrinkAfterExpiry = await request(app)
      .patch(`/api/turfs/${turf._id}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ closeTime: '21:00' });
    expect(shrinkAfterExpiry.status).toBe(200);
    expect(shrinkAfterExpiry.body.turf.closeTime).toBe('21:00');

    // 4. Confirmed booking at 20:00 blocks shrinking closeTime to 20:00 with details.confirmed.
    const conf = await bookSlot({
      token: player.token,
      turfId: turf._id,
      date,
      startTime: '20:00',
    });
    expect(conf.status).toBe(201);

    const shrinkWithConf = await request(app)
      .patch(`/api/turfs/${turf._id}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ closeTime: '20:00' });
    expect(shrinkWithConf.status).toBe(409);
    expect(shrinkWithConf.body.error.details.confirmed).toHaveLength(1);
    expect((await Turf.findById(turf._id).lean()).closeTime).toBe('21:00');
  });

  it('flags owner self-bookings, supports excludeSelf=true, and zeros net revenue on owner cancel', async () => {
    const owner = await createUser();
    const player = await createUser();
    const turf = await createTurf(owner.user.id, { pricePerHourPaise: 100000 });
    const date = dateInZone(5);

    const selfBook = await bookSlot({
      token: owner.token,
      turfId: turf._id,
      date,
      startTime: '10:00',
    });
    expect(selfBook.status).toBe(201);
    expect(selfBook.body.booking.isSelfBooking).toBe(true);

    const playerBook = await bookSlot({
      token: player.token,
      turfId: turf._id,
      date,
      startTime: '11:00',
    });
    expect(playerBook.status).toBe(201);
    expect(playerBook.body.booking.isSelfBooking).toBe(false);

    const withSelf = await request(app)
      .get('/api/owner/summary')
      .set('Authorization', `Bearer ${owner.token}`);
    expect(withSelf.status).toBe(200);
    expect(withSelf.body.totals.netPaise).toBe(200000);
    expect(withSelf.body.totals.selfBookings).toEqual({
      count: 1,
      netPaise: 100000,
    });

    const withoutSelf = await request(app)
      .get('/api/owner/summary?excludeSelf=true')
      .set('Authorization', `Bearer ${owner.token}`);
    expect(withoutSelf.status).toBe(200);
    expect(withoutSelf.body.totals.netPaise).toBe(100000);
    expect(withoutSelf.body.totals.selfBookings).toEqual({
      count: 0,
      netPaise: 0,
    });

    // Owner cancels playerBook -> contributes 0 net.
    const ownerCancel = await request(app)
      .post(`/api/owner/bookings/${playerBook.body.booking._id}/cancel`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ reason: 'Floodlight maintenance' });
    expect(ownerCancel.status).toBe(200);

    const afterCancel = await request(app)
      .get('/api/owner/summary?excludeSelf=true')
      .set('Authorization', `Bearer ${owner.token}`);
    expect(afterCancel.body.totals.grossPaise).toBe(100000);
    expect(afterCancel.body.totals.refundedPaise).toBe(100000);
    expect(afterCancel.body.totals.netPaise).toBe(0);
  });
});
