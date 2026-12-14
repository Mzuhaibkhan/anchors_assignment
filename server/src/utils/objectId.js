import mongoose from 'mongoose';
import { z } from 'zod';
import { HttpError } from './HttpError.js';

export const objectIdSchema = z
  .string()
  .refine((val) => mongoose.isValidObjectId(val), {
    message: 'Invalid identifier format',
  });

export function assertValidObjectId(id, label = 'resource') {
  if (!mongoose.isValidObjectId(id)) {
    throw new HttpError(400, 'INVALID_ID', `Invalid ${label} id.`);
  }
}
