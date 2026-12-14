import mongoose from 'mongoose';
import { DateTime } from 'luxon';
import { Booking } from '../models/Booking.js';
import { Turf } from '../models/Turf.js';
import { env } from '../config/env.js';
import { HttpError } from '../utils/HttpError.js';
import { assertValidObjectId } from '../utils/objectId.js';
import {
  SLOT_TIME_REGEX,
  daysAheadInZone,
  isValidDateString,
} from '../utils/time.js';
import { generateSlots } from './slots.js';
import { getBestEffortSlotRain, resolveRainForCancel } from './weather.js';
import { calculateRefund, describeRefund } from './refund.js';

export async function expireStaleHolds(filter = {}, now = new Date()) {
  return Booking.updateMany(
    {
      ...filter,
      status: 'HELD',
      holdExpiresAt: mongoose.trusted({ $lte: now }),
    },
    {
      $set: { status: 'EXPIRED', isActive: false },
      $unset: { holdExpiresAt: 1 },
    },
  );
}

function resolveSlot({ slots, startTime, slotStart }) {
  if (slotStart !== undefined && slotStart !== null && slotStart !== '') {
    const ms = new Date(slotStart).getTime();
    if (Number.isNaN(ms)) {
      throw new HttpError(
        422,
        'INVALID_SLOT',
        'Requested slotStart is not a valid slot for this turf.',
        { reason: 'NOT_A_SLOT' },
      );
    }
    const found = slots.find((s) => s.startUtc.getTime() === ms);
    if (!found) {
      throw new HttpError(
        422,
        'INVALID_SLOT',
        'Requested slotStart is not a valid slot for this turf.',
        { reason: 'NOT_A_SLOT' },
      );
    }
    return found;
  }

  if (!SLOT_TIME_REGEX.test(startTime || '')) {
    if (startTime === '24:00') {
      throw new HttpError(
        422,
        'INVALID_SLOT',
        'Slot is outside turf opening hours.',
        { reason: 'OUTSIDE_HOURS' },
      );
    }
    throw new HttpError(
      422,
      'INVALID_SLOT',
      'Slots must start on the hour (HH:00).',
      { reason: 'NOT_ON_HOUR' },
    );
  }

  const matches = slots.filter((s) => s.startTime === startTime);
  if (matches.length === 0) {
    throw new HttpError(
      422,
      'INVALID_SLOT',
      'Slot is outside turf opening hours.',
      { reason: 'OUTSIDE_HOURS' },
    );
  }
  if (matches.length > 1) {
    throw new HttpError(
      422,
      'INVALID_SLOT',
      'This local hour occurs twice due to daylight saving time. Please select a specific slotStart.',
      {
        reason: 'AMBIGUOUS_LOCAL_TIME',
        options: matches.map((m) => m.startUtc.toISOString()),
      },
    );
  }
  return matches[0];
}

export async function occupySlot({
  userId,
  turf,
  date,
  startTime,
  slotStart,
  status,
  now = new Date(),
}) {
  if (!turf || !turf.isActive) {
    throw new HttpError(404, 'NOT_FOUND', 'Turf not found.');
  }

  if (!isValidDateString(date)) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'Invalid date format.');
  }

  const validSlots = generateSlots({
    openTime: turf.openTime,
    closeTime: turf.closeTime,
    timezone: turf.timezone,
    date,
  });

  const targetSlot = resolveSlot({ slots: validSlots, startTime, slotStart });

  const maxAdvanceDays = Number(
    process.env.MAX_ADVANCE_DAYS ?? env.MAX_ADVANCE_DAYS,
  );
  const daysAhead = daysAheadInZone({
    date,
    zone: turf.timezone,
    now,
  });
  if (daysAhead > maxAdvanceDays) {
    throw new HttpError(
      422,
      'INVALID_SLOT',
      `Cannot book more than ${maxAdvanceDays} days in advance.`,
      { reason: 'TOO_FAR_AHEAD' },
    );
  }

  if (targetSlot.startUtc.getTime() <= now.getTime()) {
    throw new HttpError(
      422,
      'INVALID_SLOT',
      'Cannot book a slot that has already started or passed.',
      { reason: 'IN_PAST' },
    );
  }

  if (status === 'HELD') {
    await expireStaleHolds({ user: userId }, now);
    const maxActiveHolds = Number(
      process.env.MAX_ACTIVE_HOLDS_PER_USER ?? env.MAX_ACTIVE_HOLDS_PER_USER,
    );
    const activeHoldCount = await Booking.countDocuments({
      user: userId,
      status: 'HELD',
      isActive: true,
      holdExpiresAt: mongoose.trusted({ $gt: now }),
    });
    if (activeHoldCount >= maxActiveHolds) {
      throw new HttpError(
        429,
        'TOO_MANY_HOLDS',
        `You can only hold up to ${maxActiveHolds} slots at once. Confirm or release an existing hold first.`,
      );
    }
  }

  const { rainChance: rainChanceAtBooking, rainProvider } =
    await getBestEffortSlotRain({
      turf,
      slotStart: targetSlot.startUtc,
      now,
    });

  // Lazy expiry on this exact slot before attempting insert.
  await expireStaleHolds({ turf: turf._id, slotStart: targetSlot.startUtc }, now);

  const holdMinutes = Number(process.env.HOLD_MINUTES ?? env.HOLD_MINUTES);
  const holdExpiresAt =
    status === 'HELD'
      ? new Date(now.getTime() + holdMinutes * 60 * 1000)
      : null;

  let booking;
  try {
    // Deliberately insert directly without a pre-check; the partial unique index arbitrates races.
    booking = await Booking.create({
      turf: turf._id,
      user: userId,
      owner: turf.owner,
      date,
      slotStart: targetSlot.startUtc,
      slotEnd: targetSlot.endUtc,
      pricePaise: turf.pricePerHourPaise,
      status,
      isActive: true,
      isSelfBooking: String(userId) === String(turf.owner),
      rainChanceAtBooking,
      rainProvider,
      refund: null,
      holdExpiresAt,
      confirmedAt: status === 'CONFIRMED' ? now : null,
      cancelledAt: null,
    });
  } catch (err) {
    if (err?.code === 11000) {
      throw new HttpError(
        409,
        'SLOT_TAKEN',
        'Someone just booked or held this slot.',
      );
    }
    throw err;
  }

  // Post-insert re-check: catches concurrent turf deactivation or opening-hours shrink.
  const fresh = await Turf.findById(turf._id)
    .select('openTime closeTime timezone isActive')
    .lean();
  const stillValid =
    Boolean(fresh?.isActive) &&
    generateSlots({
      openTime: fresh.openTime,
      closeTime: fresh.closeTime,
      timezone: fresh.timezone,
      date,
    }).some((s) => s.startUtc.getTime() === targetSlot.startUtc.getTime());

  if (!stillValid) {
    await Booking.updateOne(
      { _id: booking._id },
      {
        $set: { status: 'EXPIRED', isActive: false },
        $unset: { holdExpiresAt: 1 },
      },
    );
    if (!fresh?.isActive) {
      throw new HttpError(404, 'NOT_FOUND', 'Turf not found.');
    }
    throw new HttpError(
      422,
      'INVALID_SLOT',
      'Slot is outside turf opening hours.',
      { reason: 'OUTSIDE_HOURS' },
    );
  }

  return booking;
}

export async function confirmHold({ bookingId, userId, now = new Date() }) {
  assertValidObjectId(bookingId, 'booking');

  const updated = await Booking.findOneAndUpdate(
    {
      _id: bookingId,
      user: userId,
      status: 'HELD',
      holdExpiresAt: mongoose.trusted({ $gt: now }),
    },
    {
      $set: { status: 'CONFIRMED', isActive: true, confirmedAt: now },
      $unset: { holdExpiresAt: 1 },
    },
    { new: true },
  );

  if (updated) {
    return updated;
  }

  const existing = await Booking.findOne({ _id: bookingId, user: userId });
  if (!existing) {
    throw new HttpError(404, 'NOT_FOUND', 'Booking not found.');
  }

  if (existing.status === 'HELD' && existing.holdExpiresAt <= now) {
    await expireStaleHolds({ _id: existing._id }, now);
    throw new HttpError(
      409,
      'HOLD_EXPIRED',
      'Your slot hold expired before confirmation.',
    );
  }

  if (existing.status === 'EXPIRED') {
    throw new HttpError(
      409,
      'HOLD_EXPIRED',
      'This slot hold has expired or been released.',
    );
  }

  throw new HttpError(
    409,
    'HOLD_EXPIRED',
    'This hold has already been confirmed or is no longer active.',
  );
}

export async function releaseHold({ bookingId, userId }) {
  assertValidObjectId(bookingId, 'booking');

  const updated = await Booking.findOneAndUpdate(
    {
      _id: bookingId,
      user: userId,
      status: 'HELD',
    },
    {
      $set: { status: 'EXPIRED', isActive: false },
      $unset: { holdExpiresAt: 1 },
    },
    { new: true },
  );

  if (updated) {
    return updated;
  }

  const existing = await Booking.findOne({ _id: bookingId, user: userId });
  if (!existing) {
    throw new HttpError(404, 'NOT_FOUND', 'Booking not found.');
  }

  if (existing.status === 'EXPIRED') {
    throw new HttpError(
      409,
      'HOLD_EXPIRED',
      'This slot hold has already been released or expired.',
    );
  }

  throw new HttpError(
    409,
    'NOT_CANCELLABLE',
    'Only active holds can be released.',
  );
}

export async function getUserBookings({
  userId,
  status,
  page = 1,
  limit = 20,
  now = new Date(),
}) {
  await expireStaleHolds({ user: userId }, now);

  const filter = { user: userId };
  if (status) {
    filter.status = status;
  } else {
    filter.status = mongoose.trusted({ $ne: 'EXPIRED' });
  }

  const [rows, total] = await Promise.all([
    Booking.find(filter)
      .populate('turf', 'name sport address geocodedAddress timezone')
      .sort({ slotStart: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Booking.countDocuments(filter),
  ]);

  const items = rows.map((row) => {
    const startTime = row.turf?.timezone
      ? DateTime.fromJSDate(row.slotStart, { zone: row.turf.timezone }).toFormat(
          'HH:00',
        )
      : DateTime.fromJSDate(row.slotStart).toFormat('HH:00');
    return {
      ...row,
      startTime,
      canCancel:
        row.status === 'CONFIRMED' && row.slotStart.getTime() > now.getTime(),
    };
  });

  return {
    items,
    page,
    limit,
    total,
    serverNow: now.toISOString(),
  };
}

async function computeQuoteForBooking({ booking, turf, now }) {
  const rainThreshold = Number(process.env.RAIN_THRESHOLD ?? env.RAIN_THRESHOLD);
  const rain = await resolveRainForCancel({ booking, turf, now });
  const result = calculateRefund({
    pricePaise: booking.pricePaise,
    slotStart: booking.slotStart,
    now,
    rainChance: rain.rainChance,
    rainThreshold,
  });

  if (!result.allowed) {
    throw new HttpError(
      409,
      'SLOT_STARTED',
      'This slot has already started and cannot be cancelled.',
    );
  }

  const message = describeRefund(result, rain.source, rain.rainProvider);
  return {
    bookingId: booking._id.toString(),
    pricePaise: booking.pricePaise,
    percent: result.percent,
    amountPaise: result.amountPaise,
    reason: result.reason,
    message,
    rainChanceUsed: result.rainChanceUsed,
    rainSource: rain.source,
    rainProvider: rain.rainProvider ?? null,
    quotedAt: now.toISOString(),
  };
}

export async function getCancelQuote({ bookingId, userId, now = new Date() }) {
  assertValidObjectId(bookingId, 'booking');

  const booking = await Booking.findOne({ _id: bookingId, user: userId });
  if (!booking) {
    throw new HttpError(404, 'NOT_FOUND', 'Booking not found.');
  }

  if (booking.status !== 'CONFIRMED') {
    throw new HttpError(
      409,
      'NOT_CANCELLABLE',
      booking.status === 'CANCELLED'
        ? 'This booking has already been cancelled.'
        : 'Only confirmed bookings can be cancelled.',
      {
        reason:
          booking.status === 'CANCELLED'
            ? 'ALREADY_CANCELLED'
            : 'NOT_CONFIRMED',
      },
    );
  }

  if (booking.slotStart.getTime() <= now.getTime()) {
    throw new HttpError(
      409,
      'SLOT_STARTED',
      'This slot has already started and cannot be cancelled.',
    );
  }

  const turf = await Turf.findById(booking.turf).lean();
  if (!turf) {
    throw new HttpError(404, 'NOT_FOUND', 'Turf not found.');
  }

  return computeQuoteForBooking({ booking, turf, now });
}

export async function cancelBooking({
  bookingId,
  userId,
  expectedAmountPaise,
  now = new Date(),
}) {
  assertValidObjectId(bookingId, 'booking');

  const booking = await Booking.findOne({ _id: bookingId, user: userId });
  if (!booking) {
    throw new HttpError(404, 'NOT_FOUND', 'Booking not found.');
  }

  if (booking.status !== 'CONFIRMED') {
    throw new HttpError(
      409,
      'NOT_CANCELLABLE',
      booking.status === 'CANCELLED'
        ? 'This booking has already been cancelled.'
        : 'Only confirmed bookings can be cancelled.',
      {
        reason:
          booking.status === 'CANCELLED'
            ? 'ALREADY_CANCELLED'
            : 'NOT_CONFIRMED',
      },
    );
  }

  if (booking.slotStart.getTime() <= now.getTime()) {
    throw new HttpError(
      409,
      'SLOT_STARTED',
      'This slot has already started and cannot be cancelled.',
    );
  }

  const turf = await Turf.findById(booking.turf).lean();
  if (!turf) {
    throw new HttpError(404, 'NOT_FOUND', 'Turf not found.');
  }

  const quote = await computeQuoteForBooking({ booking, turf, now });

  if (
    expectedAmountPaise !== undefined &&
    expectedAmountPaise !== quote.amountPaise
  ) {
    throw new HttpError(
      409,
      'QUOTE_CHANGED',
      'The refund quote changed while you were confirming. Please review the updated amount.',
      { quote },
    );
  }

  const updated = await Booking.findOneAndUpdate(
    {
      _id: bookingId,
      user: userId,
      status: 'CONFIRMED',
      slotStart: mongoose.trusted({ $gt: now }),
    },
    {
      $set: {
        status: 'CANCELLED',
        isActive: false,
        cancelledAt: now,
        cancelledBy: 'USER',
        refund: {
          amountPaise: quote.amountPaise,
          percent: quote.percent,
          reason: quote.reason,
          rainChanceUsed: quote.rainChanceUsed,
          rainSource: quote.rainSource,
          rainProvider: quote.rainProvider,
          at: now,
        },
      },
    },
    { new: true },
  );

  if (!updated) {
    const reread = await Booking.findOne({ _id: bookingId, user: userId });
    if (!reread) {
      throw new HttpError(404, 'NOT_FOUND', 'Booking not found.');
    }
    if (reread.slotStart.getTime() <= now.getTime()) {
      throw new HttpError(
        409,
        'SLOT_STARTED',
        'This slot has already started and cannot be cancelled.',
      );
    }
    throw new HttpError(
      409,
      'NOT_CANCELLABLE',
      'This booking has already been cancelled.',
      {
        reason:
          reread.status === 'CANCELLED' ? 'ALREADY_CANCELLED' : 'NOT_CONFIRMED',
      },
    );
  }

  return {
    booking: updated,
    message: quote.message,
  };
}
