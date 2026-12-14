import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { app } from '../src/app.js';
import { Turf } from '../src/models/Turf.js';
import { haversineMeters } from '../src/utils/geo.js';
import { geocodeOne } from '../src/services/geocoding.js';
import { createTurf, createUser } from './helpers.js';

describe('haversineMeters and multi-provider geocoding cross-check + key rotation', () => {
  it('computes accurate Haversine distance in meters', () => {
    const a = { lat: 12.9716, lng: 77.6408 };
    const b = { lat: 12.972, lng: 77.6418 };
    const dNear = haversineMeters(a, b);
    expect(dNear).toBeGreaterThan(100);
    expect(dNear).toBeLessThan(150);

    const mumbai = { lat: 19.0596, lng: 72.8362 };
    const dFar = haversineMeters(a, mumbai);
    expect(dFar).toBeGreaterThan(800_000);
    expect(dFar).toBeLessThan(900_000);
  });

  const decisionCases = [
    {
      label: 'both agree within 500m -> AGREED with Geoapify coordinates',
      geoapifyRes: {
        ok: true,
        status: 200,
        json: async () => ({
          results: [
            {
              lat: 12.9716,
              lon: 77.6408,
              formatted: 'Indiranagar Geoapify, Bengaluru',
              rank: { confidence: 0.9 },
            },
          ],
        }),
      },
      nominatimRes: {
        ok: true,
        status: 200,
        json: async () => [
          {
            lat: '12.9720',
            lon: '77.6412',
            display_name: 'Indiranagar Nominatim, Bengaluru',
          },
        ],
      },
      expectedStatus: 201,
      expectedCheck: 'AGREED',
      expectedProvider: 'geoapify',
    },
    {
      label: 'only one provider returns a result -> SINGLE_SOURCE',
      geoapifyRes: {
        ok: true,
        status: 200,
        json: async () => ({ results: [] }),
      },
      nominatimRes: {
        ok: true,
        status: 200,
        json: async () => [
          {
            lat: '12.9716',
            lon: '77.6408',
            display_name: 'Nominatim Only Match, Bengaluru',
          },
        ],
      },
      expectedStatus: 201,
      expectedCheck: 'SINGLE_SOURCE',
      expectedProvider: 'nominatim',
    },
    {
      label: 'disagree > 500m with Geoapify confidence >= 0.8 -> DISAGREED',
      geoapifyRes: {
        ok: true,
        status: 200,
        json: async () => ({
          results: [
            {
              lat: 12.9716,
              lon: 77.6408,
              formatted: 'Confident Geoapify Pin, Bengaluru',
              rank: { confidence: 0.92 },
            },
          ],
        }),
      },
      nominatimRes: {
        ok: true,
        status: 200,
        json: async () => [
          {
            lat: '13.0500',
            lon: '77.7000',
            display_name: 'Far Nominatim Pin, Bengaluru',
          },
        ],
      },
      expectedStatus: 201,
      expectedCheck: 'DISAGREED',
      expectedProvider: 'geoapify',
    },
    {
      label: 'disagree > 500m with low confidence -> 422 ADDRESS_AMBIGUOUS, nothing saved',
      geoapifyRes: {
        ok: true,
        status: 200,
        json: async () => ({
          results: [
            {
              lat: 12.9716,
              lon: 77.6408,
              formatted: 'MG Road Pin A',
              rank: { confidence: 0.55 },
            },
          ],
        }),
      },
      nominatimRes: {
        ok: true,
        status: 200,
        json: async () => [
          {
            lat: '13.0800',
            lon: '77.7500',
            display_name: 'MG Road Pin B',
          },
        ],
      },
      expectedStatus: 422,
      expectedCode: 'ADDRESS_AMBIGUOUS',
    },
    {
      label: 'both return empty results -> 422 ADDRESS_NOT_FOUND',
      geoapifyRes: {
        ok: true,
        status: 200,
        json: async () => ({ results: [] }),
      },
      nominatimRes: {
        ok: true,
        status: 200,
        json: async () => [],
      },
      expectedStatus: 422,
      expectedCode: 'ADDRESS_NOT_FOUND',
    },
    {
      label: 'one errors and the other returns empty -> 503 GEOCODER_UNAVAILABLE',
      geoapifyRes: { ok: false, status: 500 },
      nominatimRes: {
        ok: true,
        status: 200,
        json: async () => [],
      },
      expectedStatus: 503,
      expectedCode: 'GEOCODER_UNAVAILABLE',
    },
  ];

  it.each(decisionCases)(
    '$label',
    async ({
      geoapifyRes,
      nominatimRes,
      expectedStatus,
      expectedCheck,
      expectedProvider,
      expectedCode,
    }) => {
      process.env.GEOAPIFY_API_KEY = 'gkey-decision';
      const owner = await createUser();

      vi.stubGlobal(
        'fetch',
        vi.fn(async (url) => {
          if (url.includes('api.geoapify.com')) return geoapifyRes;
          return nominatimRes;
        }),
      );

      const res = await request(app)
        .post('/api/turfs')
        .set('Authorization', `Bearer ${owner.token}`)
        .send({
          name: 'CrossCheck Arena',
          sport: 'Football',
          address: '100 Feet Road, Indiranagar, Bengaluru',
          pricePerHourPaise: 150000,
          openTime: '06:00',
          closeTime: '22:00',
        });

      expect(res.status).toBe(expectedStatus);
      if (expectedStatus === 201) {
        expect(res.body.turf.geocodeCheck).toBe(expectedCheck);
        expect(res.body.turf.geocodeProvider).toBe(expectedProvider);
      } else {
        expect(res.body.error.code).toBe(expectedCode);
        if (expectedCode === 'ADDRESS_AMBIGUOUS') {
          expect(res.body.error.details.candidates).toHaveLength(2);
        }
        expect(await Turf.countDocuments({})).toBe(0);
      }
    },
  );

  it('rejects PATCH with ambiguous new address leaving turf completely unchanged', async () => {
    process.env.GEOAPIFY_API_KEY = 'gkey-patch';
    const owner = await createUser();
    const turf = await createTurf(owner.user.id, {
      address: 'Original Address, Bengaluru',
      location: { type: 'Point', coordinates: [77.64, 12.97] },
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url) => {
        if (url.includes('api.geoapify.com')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              results: [
                {
                  lat: 12.9,
                  lon: 77.6,
                  formatted: 'Ambiguous A',
                  rank: { confidence: 0.4 },
                },
              ],
            }),
          };
        }
        return {
          ok: true,
          status: 200,
          json: async () => [
            { lat: '13.2', lon: '77.9', display_name: 'Ambiguous B' },
          ],
        };
      }),
    );

    const patchRes = await request(app)
      .patch(`/api/turfs/${turf._id}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ name: 'Should Not Save', address: 'Vague Main Road' });

    expect(patchRes.status).toBe(422);
    expect(patchRes.body.error.code).toBe('ADDRESS_AMBIGUOUS');

    const stored = await Turf.findById(turf._id).lean();
    expect(stored.name).toBe(turf.name);
    expect(stored.address).toBe('Original Address, Bengaluru');
    expect(stored.location.coordinates).toEqual([77.64, 12.97]);
  });

  it('rotates multiple comma-separated GEOAPIFY_API_KEY values on 429/403 and falls through in geocodeOne', async () => {
    process.env.GEOAPIFY_API_KEY = 'gkey-1, gkey-2';
    const calls = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url) => {
        calls.push(url);
        if (url.includes('apiKey=gkey-1')) {
          return { ok: false, status: 429 };
        }
        if (url.includes('apiKey=gkey-2')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              results: [
                {
                  lat: 12.9352,
                  lon: 77.6245,
                  formatted: 'Koramangala, Bengaluru',
                  rank: { confidence: 0.95 },
                },
              ],
            }),
          };
        }
        return { ok: false, status: 500 };
      }),
    );

    const res = await geocodeOne('Koramangala, Bengaluru');
    expect(res).toEqual({
      provider: 'geoapify',
      lat: 12.9352,
      lng: 77.6245,
      displayName: 'Koramangala, Bengaluru',
    });
    expect(calls.some((u) => u.includes('apiKey=gkey-1'))).toBe(true);
    expect(calls.some((u) => u.includes('apiKey=gkey-2'))).toBe(true);

    // Now make all Geoapify keys fail with 500 -> geocodeOne falls through to Nominatim.
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url) => {
        if (url.includes('api.geoapify.com')) {
          return { ok: false, status: 500 };
        }
        return {
          ok: true,
          status: 200,
          json: async () => [
            {
              lat: '19.0596',
              lon: '72.8362',
              display_name: 'Bandra West, Mumbai',
            },
          ],
        };
      }),
    );

    const fallbackRes = await geocodeOne('Bandra West, Mumbai');
    expect(fallbackRes).toEqual({
      provider: 'nominatim',
      lat: 19.0596,
      lng: 72.8362,
      displayName: 'Bandra West, Mumbai',
    });
  });
});
