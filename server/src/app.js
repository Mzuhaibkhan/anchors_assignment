import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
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
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          ...helmet.contentSecurityPolicy.getDefaultDirectives(),
          'script-src': [
            "'self'",
            "'unsafe-inline'",
            'https://*.clerk.accounts.dev',
            'https://challenges.cloudflare.com',
            'https://*.protect.clerk.com',
          ],
          'style-src': [
            "'self'",
            "'unsafe-inline'",
            'https://fonts.googleapis.com',
          ],
          'font-src': ["'self'", 'data:', 'https://fonts.gstatic.com'],
          'img-src': [
            "'self'",
            'data:',
            'blob:',
            'https://img.clerk.com',
            'https://lh3.googleusercontent.com',
          ],
          'connect-src': [
            "'self'",
            'https:',
            'https://*.clerk.accounts.dev',
            'https://*.protect.clerk.com:*',
            'https://clerk-telemetry.com',
            'https://*.clerk-telemetry.com',
          ],
          'frame-src': [
            "'self'",
            'https://*.clerk.accounts.dev',
            'https://accounts.google.com',
            'https://challenges.cloudflare.com',
            'https://*.protect.clerk.com',
          ],
          'worker-src': ["'self'", 'blob:'],
        },
      },
    }),
  );

  const allowedOrigins = new Set(env.clientOrigins);
  if (process.env.RENDER_EXTERNAL_URL) {
    allowedOrigins.add(process.env.RENDER_EXTERNAL_URL.replace(/\/+$/, ''));
  }
  if (env.NODE_ENV !== 'production') {
    allowedOrigins.add('http://localhost:5173');
    allowedOrigins.add('http://127.0.0.1:5173');
  }

  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const clientDistDir = path.resolve(__dirname, '../../client/dist');
  const clientIndexHtml = path.join(clientDistDir, 'index.html');
  const hasBuiltClient =
    env.NODE_ENV !== 'test' && fs.existsSync(clientIndexHtml);

  app.use(
    cors((req, callback) => {
      const origin = req.header('Origin');
      if (!origin) return callback(null, { origin: true, credentials: false });

      const normalized = origin.replace(/\/+$/, '');
      if (allowedOrigins.has(normalized)) {
        return callback(null, { origin: true, credentials: false });
      }
      if (
        env.NODE_ENV !== 'production' &&
        /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(normalized)
      ) {
        return callback(null, { origin: true, credentials: false });
      }
      if (hasBuiltClient) {
        try {
          if (new URL(normalized).host === req.header('Host')) {
            return callback(null, { origin: true, credentials: false });
          }
        } catch {
          // Invalid Origin URL falls through to forbidden error.
        }
      }
      return callback(
        new HttpError(403, 'FORBIDDEN', `Origin ${origin} not allowed by CORS`),
      );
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

  if (hasBuiltClient) {
    app.use(express.static(clientDistDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path === '/health') {
        return next();
      }
      return res.sendFile(clientIndexHtml);
    });
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

export const app = createApp();
export default app;
