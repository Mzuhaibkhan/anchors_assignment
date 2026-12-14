import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { User } from '../models/User.js';
import { HttpError } from '../utils/HttpError.js';

function extractBearerToken(req) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  return token || null;
}

export async function requireAuth(req, _res, next) {
  try {
    const token = extractBearerToken(req);
    if (!token) {
      throw new HttpError(401, 'UNAUTHENTICATED', 'Authentication required.');
    }

    const payload = jwt.verify(token, env.JWT_SECRET, {
      algorithms: ['HS256'],
    });
    const user = await User.findById(payload.sub).lean();
    if (!user) {
      throw new HttpError(
        401,
        'UNAUTHENTICATED',
        'Account associated with this token no longer exists.',
      );
    }

    req.user = {
      id: user._id.toString(),
      name: user.name,
      email: user.email,
    };
    next();
  } catch (err) {
    if (err instanceof HttpError) return next(err);
    if (err?.name === 'TokenExpiredError') {
      return next(
        new HttpError(
          401,
          'TOKEN_EXPIRED',
          'Your session has expired. Please sign in again.',
        ),
      );
    }
    return next(
      new HttpError(401, 'UNAUTHENTICATED', 'Invalid authentication token.'),
    );
  }
}

export async function optionalAuth(req, _res, next) {
  try {
    const token = extractBearerToken(req);
    if (!token) {
      req.user = null;
      return next();
    }

    const payload = jwt.verify(token, env.JWT_SECRET, {
      algorithms: ['HS256'],
    });
    const user = await User.findById(payload.sub).lean();
    req.user = user
      ? {
          id: user._id.toString(),
          name: user.name,
          email: user.email,
        }
      : null;
    next();
  } catch {
    req.user = null;
    next();
  }
}
