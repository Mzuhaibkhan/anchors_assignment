import { z } from 'zod';
import { BOOKING_STATUSES } from '../models/Booking.js';
import { objectIdSchema } from '../utils/objectId.js';
import { DATE_REGEX } from '../utils/time.js';
import {
  getOwnerBookings,
  getOwnerSummary,
  getOwnerTurfs,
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
  const result = await getOwnerSummary(req.user.id);
  res.status(200).json(result);
}
