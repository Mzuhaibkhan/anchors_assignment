import { Router } from 'express';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { requireAuth } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import {
  handleOwnerBookings,
  handleOwnerSummary,
  handleOwnerTurfs,
  ownerBookingsQuerySchema,
} from '../controllers/ownerController.js';

const router = Router();

router.use(requireAuth);

router.get('/turfs', asyncHandler(handleOwnerTurfs));
router.get(
  '/bookings',
  validate({ query: ownerBookingsQuerySchema }),
  asyncHandler(handleOwnerBookings),
);
router.get('/summary', asyncHandler(handleOwnerSummary));

export default router;
