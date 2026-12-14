import mongoose from 'mongoose';
import { User } from '../models/User.js';
import { Turf } from '../models/Turf.js';
import { Booking } from '../models/Booking.js';

export async function ensureIndexes() {
  await Promise.all([User.init(), Turf.init(), Booking.init()]);

  const indexes = await Booking.collection.indexes();
  const hasDoubleBookingGuard = indexes.some(
    (idx) =>
      idx.unique === true &&
      idx.key?.turf === 1 &&
      idx.key?.slotStart === 1 &&
      idx.partialFilterExpression?.isActive === true,
  );

  if (!hasDoubleBookingGuard) {
    throw new Error(
      'Critical partial unique index { turf: 1, slotStart: 1 } (isActive: true) missing on bookings collection. Aborting.',
    );
  }
}

export async function connectDb(uri) {
  mongoose.set('sanitizeFilter', true);
  await mongoose.connect(uri);
  await ensureIndexes();
}
