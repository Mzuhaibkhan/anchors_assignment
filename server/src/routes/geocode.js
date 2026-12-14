import { Router } from 'express';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { validate } from '../middleware/validate.js';
import { geocodeLimiter } from '../middleware/rateLimit.js';
import {
  geocodeQuerySchema,
  handleGeocode,
} from '../controllers/geocodeController.js';

const router = Router();

router.get(
  '/',
  geocodeLimiter,
  validate({ query: geocodeQuerySchema }),
  asyncHandler(handleGeocode),
);

export default router;
