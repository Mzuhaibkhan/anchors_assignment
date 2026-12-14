import { Router } from 'express';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { optionalAuth, requireAuth } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import {
  createTurfBodySchema,
  dateQuerySchema,
  handleCreateTurf,
  handleDeleteTurf,
  handleGetSlots,
  handleGetTurf,
  handleGetWeather,
  handleListTurfs,
  handleUpdateTurf,
  listTurfsQuerySchema,
} from '../controllers/turfController.js';

const router = Router();

router.get(
  '/',
  validate({ query: listTurfsQuerySchema }),
  asyncHandler(handleListTurfs),
);
router.post(
  '/',
  requireAuth,
  validate({ body: createTurfBodySchema }),
  asyncHandler(handleCreateTurf),
);
router.get('/:id', asyncHandler(handleGetTurf));
router.patch('/:id', requireAuth, asyncHandler(handleUpdateTurf));
router.delete('/:id', requireAuth, asyncHandler(handleDeleteTurf));
router.get(
  '/:id/slots',
  optionalAuth,
  validate({ query: dateQuerySchema }),
  asyncHandler(handleGetSlots),
);
router.get(
  '/:id/weather',
  validate({ query: dateQuerySchema }),
  asyncHandler(handleGetWeather),
);

export default router;
