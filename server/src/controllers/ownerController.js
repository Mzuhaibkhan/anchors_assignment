import { z } from 'zod';
import { BOOKING_STATUSES } from '../models/Booking.js';
import { objectIdSchema } from '../utils/objectId.js';
import { DATE_REGEX } from '../utils/time.js';
import {
  getOwnerBookings,
  getOwnerSummary,
  getOwnerTurfs,
  ownerCancelBooking,
} from '../services/ownerService.js';

const optionalNonEmpty = (schema) =>
  z.preprocess((val) => (val === '' ? undefined : val), schema.optional());

export const ownerBookingsQuerySchema = z
  .object({
    turfId: optionalNonEmpty(objectIdSchema),
    status: optionalNonEmpty(z.enum(BOOKING_STATUSES)),
    from: optionalNonEmpty(z.string().regex(DATE_REGEX, 'from must be YYYY-MM-DD')),
    to: optionalNonEmpty(z.string().regex(DATE_REGEX, 'to must be YYYY-MM-DD')),
    page: optionalNonEmpty(z.coerce.number().int().min(1)).default(1),
    limit: optionalNonEmpty(z.coerce.number().int().min(1).max(50)).default(20),
  })
  .strict();

export const ownerSummaryQuerySchema = z
  .object({
    excludeSelf: optionalNonEmpty(z.enum(['true', 'false'])),
  })
  .strict();

export const ownerCancelBodySchema = z.preprocess(
  (val) => val ?? {},
  z
    .object({
      reason: z
        .string()
        .trim()
        .max(200, 'Reason cannot exceed 200 characters')
        .optional(),
    })
    .strict(),
);

export async function handleOwnerTurfs(req, res) {
  const result = await getOwnerTurfs(req.user.id);
  res.status(200).json(result);
}

export async function handleOwnerBookings(req, res) {
  const result = await getOwnerBookings({
    ownerId: req.user.id,
    ...req.query,
  });
  res.status(200).json(result);
}

export async function handleOwnerSummary(req, res) {
  const excludeSelf = req.query.excludeSelf === 'true';
  const result = await getOwnerSummary(req.user.id, { excludeSelf });
  res.status(200).json(result);
}

export async function handleOwnerCancelBooking(req, res) {
  const result = await ownerCancelBooking({
    bookingId: req.params.id,
    ownerId: req.user.id,
    reason: req.body.reason,
  });
  res.status(200).json(result);
}
