import { Router } from 'express';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { requireAuth } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import {
  handleOwnerBookings,
  handleOwnerCancelBooking,
  handleOwnerSummary,
  handleOwnerTurfs,
  ownerBookingsQuerySchema,
  ownerCancelBodySchema,
  ownerSummaryQuerySchema,
} from '../controllers/ownerController.js';

const router = Router();

router.use(requireAuth);

router.get('/turfs', asyncHandler(handleOwnerTurfs));
router.get(
  '/bookings',
  validate({ query: ownerBookingsQuerySchema }),
  asyncHandler(handleOwnerBookings),
);
router.post(
  '/bookings/:id/cancel',
  validate({ body: ownerCancelBodySchema }),
  asyncHandler(handleOwnerCancelBooking),
);
router.get(
  '/summary',
  validate({ query: ownerSummaryQuerySchema }),
  asyncHandler(handleOwnerSummary),
);

export default router;
