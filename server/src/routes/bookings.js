import { Router } from 'express';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { requireAuth } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import {
  cancelBodySchema,
  createBookingBodySchema,
  emptyBodySchema,
  handleCancelBooking,
  handleConfirmHold,
  handleCreateDirectBooking,
  handleCreateHold,
  handleGetCancelQuote,
  handleMyBookings,
  handleReleaseHold,
  myBookingsQuerySchema,
} from '../controllers/bookingController.js';

const router = Router();

router.use(requireAuth);

router.get(
  '/me',
  validate({ query: myBookingsQuerySchema }),
  asyncHandler(handleMyBookings),
);
router.post(
  '/',
  validate({ body: createBookingBodySchema }),
  asyncHandler(handleCreateDirectBooking),
);
router.post(
  '/hold',
  validate({ body: createBookingBodySchema }),
  asyncHandler(handleCreateHold),
);
router.post(
  '/:id/confirm',
  validate({ body: emptyBodySchema }),
  asyncHandler(handleConfirmHold),
);
router.post(
  '/:id/release',
  validate({ body: emptyBodySchema }),
  asyncHandler(handleReleaseHold),
);
router.get('/:id/cancel-quote', asyncHandler(handleGetCancelQuote));
router.post(
  '/:id/cancel',
  validate({ body: cancelBodySchema }),
  asyncHandler(handleCancelBooking),
);

export default router;
