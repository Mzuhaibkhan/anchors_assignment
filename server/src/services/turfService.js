import mongoose from 'mongoose';
import { DateTime } from 'luxon';
import { Turf } from '../models/Turf.js';
import { Booking } from '../models/Booking.js';
import { env } from '../config/env.js';
import { HttpError } from '../utils/HttpError.js';
import { assertValidObjectId } from '../utils/objectId.js';
import { escapeRegex } from '../utils/regex.js';
import { parseHour } from '../utils/time.js';
import { geocodeForSave } from './geocoding.js';
import { expireStaleHolds } from './bookingService.js';

export async function createTurf({
  ownerId,
  name,
  sport,
  address,
  pricePerHourPaise,
  openTime,
  closeTime,
}) {
  const openHour = parseHour(openTime);
  const closeHour = parseHour(closeTime);
  if (closeHour <= openHour) {
    throw new HttpError(
      400,
      'VALIDATION_ERROR',
      'Closing time must be later than opening time (overnight hours are not supported).',
    );
  }

  const geo = await geocodeForSave(address);

  const turf = await Turf.create({
    owner: ownerId,
    name: name.trim(),
    sport,
    address: address.trim(),
    geocodedAddress: geo.displayName,
    location: {
      type: 'Point',
      coordinates: [geo.lng, geo.lat],
    },
    pricePerHourPaise,
    openTime,
    closeTime,
    timezone: process.env.DEFAULT_TIMEZONE ?? env.DEFAULT_TIMEZONE,
    geocodeProvider: geo.provider,
    geocodeCheck: geo.check,
    geocodeDistanceM: geo.distanceM ?? null,
    isActive: true,
  });

  return turf;
}

export async function listTurfs({
  lat,
  lng,
  radiusKm = 25,
  sport,
  q,
  page = 1,
  limit = 20,
}) {
  const hasLat = lat !== undefined;
  const hasLng = lng !== undefined;

  if (hasLat !== hasLng) {
    throw new HttpError(
      400,
      'VALIDATION_ERROR',
      'Both lat and lng must be provided together.',
    );
  }

  const queryFilter = { isActive: true };
  if (sport) {
    queryFilter.sport = sport;
  }
  if (q && q.trim()) {
    const rx = new RegExp(escapeRegex(q.trim()), 'i');
    queryFilter.$or = [{ name: rx }, { address: rx }];
  }

  if (hasLat && hasLng) {
    const [result] = await Turf.aggregate([
      {
        $geoNear: {
          near: { type: 'Point', coordinates: [lng, lat] },
          distanceField: 'distanceMeters',
          spherical: true,
          maxDistance: radiusKm * 1000,
          query: queryFilter,
        },
      },
      {
        $facet: {
          items: [{ $skip: (page - 1) * limit }, { $limit: limit }],
          total: [{ $count: 'n' }],
        },
      },
    ]);

    const items = (result?.items ?? []).map((item) => ({
      ...item,
      distanceKm: Math.round((item.distanceMeters / 1000) * 10) / 10,
    }));
    const total = result?.total?.[0]?.n ?? 0;
    return { items, page, limit, total };
  }

  const [items, total] = await Promise.all([
    Turf.find(queryFilter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Turf.countDocuments(queryFilter),
  ]);

  return { items, page, limit, total };
}

export async function getTurfById(turfId) {
  assertValidObjectId(turfId, 'turf');
  const turf = await Turf.findOne({ _id: turfId, isActive: true }).lean();
  if (!turf) {
    throw new HttpError(404, 'NOT_FOUND', 'Turf not found.');
  }
  return turf;
}

export async function updateTurf({ turfId, userId, updates, now = new Date() }) {
  assertValidObjectId(turfId, 'turf');

  const turf = await Turf.findOne({ _id: turfId, isActive: true });
  if (!turf) {
    throw new HttpError(404, 'NOT_FOUND', 'Turf not found.');
  }

  // Ownership check before any geocoding or validation work.
  if (turf.owner.toString() !== userId) {
    throw new HttpError(
      403,
      'FORBIDDEN',
      'Only the turf owner can edit this turf.',
    );
  }

  const nextOpen = updates.openTime ?? turf.openTime;
  const nextClose = updates.closeTime ?? turf.closeTime;
  const openHour = parseHour(nextOpen);
  const closeHour = parseHour(nextClose);
  if (closeHour <= openHour) {
    throw new HttpError(
      400,
      'VALIDATION_ERROR',
      'Closing time must be later than opening time (overnight hours are not supported).',
    );
  }

  const hoursChanged =
    updates.openTime !== undefined || updates.closeTime !== undefined;
  if (hoursChanged) {
    await expireStaleHolds({ turf: turf._id }, now);
    const futureActive = await Booking.find({
      turf: turf._id,
      isActive: true,
      slotStart: mongoose.trusted({ $gt: now }),
    }).lean();

    const conflictingDates = new Set();
    for (const booking of futureActive) {
      if (
        booking.status === 'HELD' &&
        (!booking.holdExpiresAt || booking.holdExpiresAt <= now)
      ) {
        continue;
      }
      const slotHour = DateTime.fromJSDate(booking.slotStart, {
        zone: turf.timezone,
      }).hour;
      if (slotHour < openHour || slotHour >= closeHour) {
        conflictingDates.add(booking.date);
      }
    }

    if (conflictingDates.size > 0) {
      throw new HttpError(
        409,
        'TURF_HAS_BOOKINGS',
        'Cannot change opening hours because existing future bookings fall outside the new window.',
        { conflictingDates: Array.from(conflictingDates).sort() },
      );
    }
  }

  if (
    updates.address !== undefined &&
    updates.address.trim() !== turf.address
  ) {
    const trimmedAddress = updates.address.trim();
    const geo = await geocodeForSave(trimmedAddress);
    turf.address = trimmedAddress;
    turf.geocodedAddress = geo.displayName;
    turf.location = {
      type: 'Point',
      coordinates: [geo.lng, geo.lat],
    };
    turf.geocodeProvider = geo.provider;
    turf.geocodeCheck = geo.check;
    turf.geocodeDistanceM = geo.distanceM ?? null;
  }

  if (updates.name !== undefined) turf.name = updates.name.trim();
  if (updates.sport !== undefined) turf.sport = updates.sport;
  if (updates.pricePerHourPaise !== undefined) {
    turf.pricePerHourPaise = updates.pricePerHourPaise;
  }
  if (updates.openTime !== undefined) turf.openTime = updates.openTime;
  if (updates.closeTime !== undefined) turf.closeTime = updates.closeTime;

  await turf.save();
  return turf;
}

export async function deleteTurf({ turfId, userId, now = new Date() }) {
  assertValidObjectId(turfId, 'turf');

  const turf = await Turf.findOne({ _id: turfId, isActive: true });
  if (!turf) {
    throw new HttpError(404, 'NOT_FOUND', 'Turf not found.');
  }

  if (turf.owner.toString() !== userId) {
    throw new HttpError(
      403,
      'FORBIDDEN',
      'Only the turf owner can delete this turf.',
    );
  }

  await expireStaleHolds({ turf: turf._id }, now);

  const hasFutureBooking = await Booking.exists({
    turf: turf._id,
    isActive: true,
    slotStart: mongoose.trusted({ $gt: now }),
  });

  if (hasFutureBooking) {
    throw new HttpError(
      409,
      'TURF_HAS_BOOKINGS',
      'Cannot delete turf while future active bookings exist.',
    );
  }

  turf.isActive = false;
  await turf.save();
  return turf;
}
