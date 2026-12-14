import mongoose from 'mongoose';
import { env } from './config/env.js';
import { connectDb } from './config/db.js';
import { app } from './app.js';
import { startHoldSweeper } from './jobs/holdSweeper.js';

let server;
let sweeper;

async function start() {
  await connectDb(env.MONGODB_URI);

  if (env.NODE_ENV !== 'test') {
    sweeper = startHoldSweeper();
  }

  server = app.listen(env.PORT, () => {
    console.log(
      `TurfUp API listening on port ${env.PORT} (${env.NODE_ENV})`,
    );
  });
}

async function shutdown(signal) {
  console.log(`Received ${signal}. Closing server gracefully...`);
  sweeper?.stop();

  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  await mongoose.connection.close();
  process.exit(0);
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

process.on('unhandledRejection', (reason) => {
  console.error('[UnhandledRejection]', reason);
});

start().catch((err) => {
  console.error('Failed to start TurfUp server:', err);
  process.exit(1);
});
