import { z } from 'zod';
import { geocode } from '../services/geocoding.js';

export const geocodeQuerySchema = z
  .object({
    q: z.string().trim().min(2, 'Search query must be at least 2 characters').max(200),
  })
  .strict();

export async function handleGeocode(req, res) {
  const result = await geocode(req.query.q);
  res.status(200).json(result);
}
