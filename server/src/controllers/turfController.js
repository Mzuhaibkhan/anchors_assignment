import { z } from 'zod';
import { SPORTS, Turf } from '../models/Turf.js';
import { Booking } from '../models/Booking.js';
import { env } from '../config/env.js';
import { HttpError } from '../utils/HttpError.js';
import { assertValidObjectId } from '../utils/objectId.js';
import {
  CLOSE_TIME_REGEX,
  DATE_REGEX,
  OPEN_TIME_REGEX,
  daysAheadInZone,
  isValidDateString,
} from '../utils/time.js';
import {
  createTurf,
  deleteTurf,
  getTurfById,
  listTurfs,
  updateTurf,
} from '../services/turfService.js';
import { buildSlotView, generateSlots } from '../services/slots.js';
import { expireStaleHolds } from '../services/bookingService.js';
import { getWeatherForSlots } from '../services/weather.js';

const optionalNonEmpty = (schema) =>
  z.preprocess((val) => (val === '' ? undefined : val), schema.optional());

export const listTurfsQuerySchema = z
  .object({
    lat: optionalNonEmpty(z.coerce.number().min(-90).max(90)),
    lng: optionalNonEmpty(z.coerce.number().min(-180).max(180)),
    radiusKm: optionalNonEmpty(z.coerce.number().min(1).max(100)).default(25),
    sport: optionalNonEmpty(z.enum(SPORTS)),
    q: optionalNonEmpty(z.string().max(100)),
    page: optionalNonEmpty(z.coerce.number().int().min(1)).default(1),
    limit: optionalNonEmpty(z.coerce.number().int().min(1).max(50)).default(20),
  })
  .strict();

export const createTurfBodySchema = z
  .object({
    name: z.string().trim().min(2).max(80),
    sport: z.enum(SPORTS),
    address: z.string().trim().min(5).max(200),
    pricePerHourPaise: z.number().int().positive().max(10_000_000),
    openTime: z.string().regex(OPEN_TIME_REGEX, 'openTime must be HH:00 (00:00-23:00)'),
    closeTime: z
      .string()
      .regex(CLOSE_TIME_REGEX, 'closeTime must be HH:00 (00:00-24:00)'),
  })
  .strict();

export const updateTurfBodySchema = createTurfBodySchema
  .partial()
  .strict()
  .refine((obj) => Object.keys(obj).length > 0, {
    message: 'At least one field must be provided for update.',
  });

export const dateQuerySchema = z
  .object({
    date: z.string().regex(DATE_REGEX, 'date must be YYYY-MM-DD'),
  })
  .strict();

export async function handleListTurfs(req, res) {
  const result = await listTurfs(req.query);
  res.status(200).json(result);
}

export async function handleGetTurf(req, res) {
  const turf = await getTurfById(req.params.id);
  res.status(200).json({ turf });
}

export async function handleCreateTurf(req, res) {
  const turf = await createTurf({
    ownerId: req.user.id,
    ...req.body,
  });
  res.status(201).json({ turf });
}

export async function handleUpdateTurf(req, res) {
  assertValidObjectId(req.params.id, 'turf');

  const existing = await Turf.findOne({
    _id: req.params.id,
    isActive: true,
  }).lean();
  if (!existing) {
    throw new HttpError(404, 'NOT_FOUND', 'Turf not found.');
  }
  if (existing.owner.toString() !== req.user.id) {
    throw new HttpError(
      403,
      'FORBIDDEN',
      'Only the turf owner can edit this turf.',
    );
  }

  const updates = updateTurfBodySchema.parse(req.body);
  const turf = await updateTurf({
    turfId: req.params.id,
    userId: req.user.id,
    updates,
  });
  res.status(200).json({ turf });
}

export async function handleDeleteTurf(req, res) {
  const turf = await deleteTurf({
    turfId: req.params.id,
    userId: req.user.id,
  });
  res.status(200).json({ turf });
}

export async function handleGetSlots(req, res) {
  assertValidObjectId(req.params.id, 'turf');
  const { date } = req.query;

  if (!isValidDateString(date)) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'Invalid calendar date.');
  }

  const turf = await Turf.findOne({ _id: req.params.id, isActive: true }).lean();
  if (!turf) {
    throw new HttpError(404, 'NOT_FOUND', 'Turf not found.');
  }

  const now = new Date();
  const maxAdvanceDays = Number(
    process.env.MAX_ADVANCE_DAYS ?? env.MAX_ADVANCE_DAYS,
  );
  const daysAhead = daysAheadInZone({ date, zone: turf.timezone, now });
  if (daysAhead > maxAdvanceDays) {
    throw new HttpError(
      400,
      'DATE_OUT_OF_RANGE',
      `Cannot view slots more than ${maxAdvanceDays} days in advance.`,
    );
  }

  await expireStaleHolds({ turf: turf._id, date }, now);

  const bookings = await Booking.find({
    turf: turf._id,
    date,
    isActive: true,
  }).lean();

  const generated = generateSlots({
    openTime: turf.openTime,
    closeTime: turf.closeTime,
    timezone: turf.timezone,
    date,
  });

  const slots = buildSlotView({
    slots: generated,
    bookings,
    now,
    userId: req.user?.id ?? null,
    pricePerHourPaise: turf.pricePerHourPaise,
  });

  res.status(200).json({
    turf: {
      id: turf._id.toString(),
      name: turf.name,
      sport: turf.sport,
      address: turf.address,
      geocodedAddress: turf.geocodedAddress,
      timezone: turf.timezone,
      openTime: turf.openTime,
      closeTime: turf.closeTime,
      pricePerHourPaise: turf.pricePerHourPaise,
    },
    date,
    serverNow: now.toISOString(),
    slots,
  });
}

export async function handleGetWeather(req, res) {
  assertValidObjectId(req.params.id, 'turf');
  const { date } = req.query;

  if (!isValidDateString(date)) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'Invalid calendar date.');
  }

  const turf = await Turf.findOne({ _id: req.params.id, isActive: true }).lean();
  if (!turf) {
    throw new HttpError(404, 'NOT_FOUND', 'Turf not found.');
  }

  const now = new Date();
  const slots = generateSlots({
    openTime: turf.openTime,
    closeTime: turf.closeTime,
    timezone: turf.timezone,
    date,
  });

  const payload = await getWeatherForSlots({ turf, date, slots, now });
  res.status(200).json(payload);
}
