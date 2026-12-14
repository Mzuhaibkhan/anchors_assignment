import { Router } from 'express';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { requireAuth } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { authLimiter } from '../middleware/rateLimit.js';
import {
  clerkBodySchema,
  handleClerkAuth,
  handleLogin,
  handleMe,
  handleSignup,
  loginBodySchema,
  signupBodySchema,
} from '../controllers/authController.js';

const router = Router();

router.use(authLimiter);

router.post(
  '/signup',
  validate({ body: signupBodySchema }),
  asyncHandler(handleSignup),
);
router.post(
  '/login',
  validate({ body: loginBodySchema }),
  asyncHandler(handleLogin),
);
router.post(
  '/clerk',
  validate({ body: clerkBodySchema }),
  asyncHandler(handleClerkAuth),
);
router.get('/me', requireAuth, asyncHandler(handleMe));

export default router;
