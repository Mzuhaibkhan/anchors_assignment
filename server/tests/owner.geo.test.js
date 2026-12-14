import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { app } from '../src/app.js';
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
});
