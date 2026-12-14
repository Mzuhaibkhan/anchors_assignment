import mongoose from 'mongoose';
import { DateTime } from 'luxon';
import { Turf } from '../models/Turf.js';
import { Booking } from '../models/Booking.js';
import { HttpError } from '../utils/HttpError.js';
import { assertValidObjectId } from '../utils/objectId.js';
import { expireStaleHolds } from './bookingService.js';
import { describeRefund } from './refund.js';

export async function getOwnerTurfs(ownerId) {
  const items = await Turf.find({ owner: ownerId, isActive: true })
    .sort({ createdAt: -1 })
    .lean();
  return { items };
}

export async function getOwnerBookings({
  ownerId,
  turfId,
  status,
  from,
  to,
  page = 1,
  limit = 20,
  now = new Date(),
}) {
  await expireStaleHolds({ owner: ownerId }, now);

  const filter = { owner: ownerId };

  if (turfId) {
    assertValidObjectId(turfId, 'turf');
    const turf = await Turf.findById(turfId).lean();
    if (!turf || turf.owner.toString() !== ownerId) {
      throw new HttpError(
        403,
        'FORBIDDEN',
        'You do not have access to bookings for this turf.',
      );
    }
    filter.turf = turfId;
  }

  if (status) {
    filter.status = status;
  }

  if (from || to) {
    const dateRange = {};
    if (from) dateRange.$gte = from;
    if (to) dateRange.$lte = to;
    filter.date = mongoose.trusted(dateRange);
  }

  const [rows, total] = await Promise.all([
    Booking.find(filter)
      .populate('turf', 'name sport timezone')
      .populate('user', 'name email')
      .sort({ slotStart: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Booking.countDocuments(filter),
  ]);

  const items = rows.map((row) => ({
    ...row,
    startTime: row.turf?.timezone
      ? DateTime.fromJSDate(row.slotStart, { zone: row.turf.timezone }).toFormat(
          'HH:00',
        )
      : DateTime.fromJSDate(row.slotStart).toFormat('HH:00'),
  }));

  return { items, page, limit, total };
}

export async function getOwnerSummary(
  ownerId,
  { excludeSelf = false } = {},
) {
  const ownerObjectId = new mongoose.Types.ObjectId(ownerId);

  const matchFilter = {
    owner: ownerObjectId,
    status: { $in: ['CONFIRMED', 'CANCELLED'] },
  };
  if (excludeSelf) {
    matchFilter.isSelfBooking = false;
  }

  const rows = await Booking.aggregate([
    { $match: matchFilter },
    {
      $group: {
        _id: '$turf',
        confirmedCount: {
          $sum: { $cond: [{ $eq: ['$status', 'CONFIRMED'] }, 1, 0] },
        },
        cancelledCount: {
          $sum: { $cond: [{ $eq: ['$status', 'CANCELLED'] }, 1, 0] },
        },
        grossPaise: { $sum: '$pricePaise' },
        refundedPaise: {
          $sum: { $ifNull: ['$refund.amountPaise', 0] },
        },
        selfCount: { $sum: { $cond: ['$isSelfBooking', 1, 0] } },
        selfNetPaise: {
          $sum: {
            $cond: [
              '$isSelfBooking',
              {
                $subtract: [
                  '$pricePaise',
                  { $ifNull: ['$refund.amountPaise', 0] },
                ],
              },
              0,
            ],
          },
        },
      },
    },
    {
      $addFields: {
        netPaise: { $subtract: ['$grossPaise', '$refundedPaise'] },
      },
    },
  ]);

  const turfIds = rows.map((r) => r._id);
  const turfs = turfIds.length
    ? await Turf.find({ _id: mongoose.trusted({ $in: turfIds }) })
        .select('name sport isActive')
        .lean()
    : [];
  const turfMap = new Map(turfs.map((t) => [t._id.toString(), t]));

  const perTurf = rows.map((r) => {
    const t = turfMap.get(r._id.toString());
    return {
      turfId: r._id.toString(),
      turfName: t?.name ?? 'Unknown turf',
      sport: t?.sport ?? 'Other',
      isActive: t?.isActive ?? false,
      confirmedCount: r.confirmedCount,
      cancelledCount: r.cancelledCount,
      grossPaise: r.grossPaise,
      refundedPaise: r.refundedPaise,
      netPaise: r.netPaise,
      selfBookings: {
        count: r.selfCount,
        netPaise: r.selfNetPaise,
      },
    };
  });

  const totals = perTurf.reduce(
    (acc, row) => ({
      confirmedCount: acc.confirmedCount + row.confirmedCount,
      cancelledCount: acc.cancelledCount + row.cancelledCount,
      grossPaise: acc.grossPaise + row.grossPaise,
      refundedPaise: acc.refundedPaise + row.refundedPaise,
      netPaise: acc.netPaise + row.netPaise,
      selfBookings: {
        count: acc.selfBookings.count + row.selfBookings.count,
        netPaise: acc.selfBookings.netPaise + row.selfBookings.netPaise,
      },
    }),
    {
      confirmedCount: 0,
      cancelledCount: 0,
      grossPaise: 0,
      refundedPaise: 0,
      netPaise: 0,
      selfBookings: { count: 0, netPaise: 0 },
    },
  );

  return {
    turfs: perTurf,
    totals,
  };
}

export async function ownerCancelBooking({
  bookingId,
  ownerId,
  reason,
  now = new Date(),
}) {
  assertValidObjectId(bookingId, 'booking');

  const trimmedReason = reason?.trim() || null;

  const cancelled = await Booking.findOneAndUpdate(
    {
      _id: bookingId,
      owner: ownerId,
      status: 'CONFIRMED',
      slotStart: mongoose.trusted({ $gt: now }),
    },
    [
      {
        $set: {
          status: 'CANCELLED',
          isActive: false,
          cancelledAt: now,
          cancelledBy: 'OWNER',
          cancelReason: { $literal: trimmedReason },
          refund: {
            amountPaise: '$pricePaise',
            percent: 100,
            reason: 'OWNER_CANCELLED',
            rainChanceUsed: null,
            rainSource: 'not_needed',
            rainProvider: null,
            at: now,
          },
        },
      },
    ],
    { new: true },
  );

  if (!cancelled) {
    const existing = await Booking.findOne({
      _id: bookingId,
      owner: ownerId,
    }).lean();
    if (!existing) {
      throw new HttpError(404, 'NOT_FOUND', 'Booking not found.');
    }
    if (existing.status !== 'CONFIRMED') {
      throw new HttpError(
        409,
        'NOT_CANCELLABLE',
        existing.status === 'CANCELLED'
          ? 'This booking has already been cancelled.'
          : 'Only confirmed bookings can be cancelled.',
        {
          reason:
            existing.status === 'CANCELLED'
              ? 'ALREADY_CANCELLED'
              : 'NOT_CONFIRMED',
        },
      );
    }
    throw new HttpError(
      409,
      'SLOT_STARTED',
      'This slot has already started and cannot be cancelled.',
    );
  }

  return {
    booking: cancelled,
    message: describeRefund(
      { allowed: true, reason: 'OWNER_CANCELLED' },
      'not_needed',
      null,
      trimmedReason,
    ),
  };
}
