import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import mongoose from 'mongoose';
import { env } from './config/env.js';
import { apiLimiter } from './middleware/rateLimit.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { HttpError } from './utils/HttpError.js';
import authRoutes from './routes/auth.js';
import turfRoutes from './routes/turfs.js';
import bookingRoutes from './routes/bookings.js';
import ownerRoutes from './routes/owner.js';
import geocodeRoutes from './routes/geocode.js';

mongoose.set('sanitizeFilter', true);

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);
  app.use(helmet());

  const allowedOrigins = new Set(env.clientOrigins);
  if (env.NODE_ENV !== 'production') {
    allowedOrigins.add('http://localhost:5173');
    allowedOrigins.add('http://127.0.0.1:5173');
  }

  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) return callback(null, true);
        const normalized = origin.replace(/\/+$/, '');
        if (allowedOrigins.has(normalized)) {
          return callback(null, true);
        }
        if (
          env.NODE_ENV !== 'production' &&
          /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(normalized)
        ) {
          return callback(null, true);
        }
        return callback(
          new HttpError(403, 'FORBIDDEN', `Origin ${origin} not allowed by CORS`),
        );
      },
      credentials: false,
    }),
  );

  app.use(express.json({ limit: '10kb' }));

  if (env.NODE_ENV !== 'test') {
    app.use(morgan('dev'));
  }

  app.get('/health', (_req, res) => {
    res.status(200).json({
      status: 'ok',
      db: mongoose.connection.readyState,
      uptime: Math.round(process.uptime()),
    });
  });

  app.use('/api', apiLimiter);
  app.use('/api/auth', authRoutes);
  app.use('/api/turfs', turfRoutes);
  app.use('/api/bookings', bookingRoutes);
  app.use('/api/owner', ownerRoutes);
  app.use('/api/geocode', geocodeRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

export const app = createApp();
export default app;
