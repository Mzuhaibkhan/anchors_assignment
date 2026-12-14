import { ZodError } from 'zod';
import mongoose from 'mongoose';
import { HttpError } from '../utils/HttpError.js';
import { env } from '../config/env.js';

export function notFoundHandler(req, _res, next) {
  next(
    new HttpError(
      404,
      'NOT_FOUND',
      `Route ${req.method} ${req.originalUrl} not found.`,
    ),
  );
}

export function errorHandler(err, _req, res, _next) {
  if (err instanceof HttpError) {
    return res.status(err.status).json({
      error: {
        code: err.code,
        message: err.message,
        ...(err.details !== undefined ? { details: err.details } : {}),
      },
    });
  }

  if (err instanceof ZodError) {
    return res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid request data.',
        details: err.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      },
    });
  }

  if (err instanceof mongoose.Error.CastError) {
    return res.status(400).json({
      error: {
        code: 'INVALID_ID',
        message: 'Invalid resource identifier.',
      },
    });
  }

  if (err?.type === 'entity.parse.failed' || err instanceof SyntaxError) {
    return res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Malformed JSON request body.',
      },
    });
  }

  if (err?.code === 11000) {
    if (err.keyPattern?.email) {
      return res.status(409).json({
        error: {
          code: 'EMAIL_TAKEN',
          message: 'An account with this email already exists.',
        },
      });
    }
    return res.status(409).json({
      error: {
        code: 'SLOT_TAKEN',
        message: 'This resource already exists or is currently occupied.',
      },
    });
  }

  if (err?.name === 'TokenExpiredError') {
    return res.status(401).json({
      error: {
        code: 'TOKEN_EXPIRED',
        message: 'Your session has expired. Please sign in again.',
      },
    });
  }

  if (err?.name === 'JsonWebTokenError') {
    return res.status(401).json({
      error: {
        code: 'UNAUTHENTICATED',
        message: 'Invalid authentication token.',
      },
    });
  }

  if (env.NODE_ENV !== 'test') {
    console.error('[UnhandledError]', err);
  }

  return res.status(500).json({
    error: {
      code: 'INTERNAL',
      message: 'Something went wrong on the server.',
    },
  });
}
