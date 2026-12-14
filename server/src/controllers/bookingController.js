import { z } from 'zod';
import { Turf } from '../models/Turf.js';
import { BOOKING_STATUSES } from '../models/Booking.js';
import { env } from '../config/env.js';
import { HttpError } from '../utils/HttpError.js';
import { objectIdSchema } from '../utils/objectId.js';
import { DATE_REGEX, isValidDateString } from '../utils/time.js';
import {
  cancelBooking,
  confirmHold,
  getCancelQuote,
  getUserBookings,
  occupySlot,
  releaseHold,
} from '../services/bookingService.js';

const optionalNonEmpty = (schema) =>
  z.preprocess((val) => (val === '' ? undefined : val), schema.optional());

export const createBookingBodySchema = z
  .object({
    turfId: objectIdSchema,
    date: z.string().regex(DATE_REGEX, 'date must be YYYY-MM-DD'),
    startTime: z.string().min(1).optional(),
    slotStart: z.string().min(1).optional(),
  })
  .strict()
  .refine((data) => Boolean(data.startTime || data.slotStart), {
    message: 'Either startTime or slotStart is required',
  });

export const cancelBodySchema = z.preprocess(
  (val) => val ?? {},
  z
    .object({
      expectedAmountPaise: z.number().int().min(0).optional(),
    })
    .strict(),
);

export const emptyBodySchema = z.preprocess(
  (val) => val ?? {},
  z.object({}).strict(),
);

export const myBookingsQuerySchema = z
  .object({
    status: optionalNonEmpty(z.enum(BOOKING_STATUSES)),
    page: optionalNonEmpty(z.coerce.number().int().min(1)).default(1),
    limit: optionalNonEmpty(z.coerce.number().int().min(1).max(50)).default(20),
  })
  .strict();

export async function handleCreateDirectBooking(req, res) {
  const { turfId, date, startTime, slotStart } = req.body;
  if (!isValidDateString(date)) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'Invalid calendar date.');
  }

  const turf = await Turf.findOne({ _id: turfId, isActive: true }).lean();
  if (!turf) {
    throw new HttpError(404, 'NOT_FOUND', 'Turf not found.');
  }

  const now = new Date();
  const booking = await occupySlot({
    userId: req.user.id,
    turf,
    date,
    startTime,
    slotStart,
    status: 'CONFIRMED',
    now,
  });

  res.status(201).json({
    booking,
    serverNow: now.toISOString(),
  });
}

export async function handleCreateHold(req, res) {
  const { turfId, date, startTime, slotStart } = req.body;
  if (!isValidDateString(date)) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'Invalid calendar date.');
  }

  const turf = await Turf.findOne({ _id: turfId, isActive: true }).lean();
  if (!turf) {
    throw new HttpError(404, 'NOT_FOUND', 'Turf not found.');
  }

  const now = new Date();
  const booking = await occupySlot({
    userId: req.user.id,
    turf,
    date,
    startTime,
    slotStart,
    status: 'HELD',
    now,
  });

  const threshold = Number(process.env.RAIN_THRESHOLD ?? env.RAIN_THRESHOLD);
  res.status(201).json({
    booking,
    holdExpiresAt: booking.holdExpiresAt.toISOString(),
    serverNow: now.toISOString(),
    rainChanceAtBooking: booking.rainChanceAtBooking,
    rainProvider: booking.rainProvider,
    rain: {
      chance: booking.rainChanceAtBooking,
      provider: booking.rainProvider,
      high:
        booking.rainChanceAtBooking != null &&
        booking.rainChanceAtBooking >= threshold,
      threshold,
    },
  });
}

export async function handleConfirmHold(req, res) {
  const booking = await confirmHold({
    bookingId: req.params.id,
    userId: req.user.id,
  });
  res.status(200).json({ booking });
}

export async function handleReleaseHold(req, res) {
  const booking = await releaseHold({
    bookingId: req.params.id,
    userId: req.user.id,
  });
  res.status(200).json({ booking });
}

export async function handleMyBookings(req, res) {
  const result = await getUserBookings({
    userId: req.user.id,
    ...req.query,
  });
  res.status(200).json(result);
}

export async function handleGetCancelQuote(req, res) {
  const quote = await getCancelQuote({
    bookingId: req.params.id,
    userId: req.user.id,
  });
  res.status(200).json(quote);
}

export async function handleCancelBooking(req, res) {
  const result = await cancelBooking({
    bookingId: req.params.id,
    userId: req.user.id,
    expectedAmountPaise: req.body.expectedAmountPaise,
  });
  res.status(200).json(result);
}
