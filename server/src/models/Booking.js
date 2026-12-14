import mongoose from 'mongoose';

export const BOOKING_STATUSES = ['HELD', 'CONFIRMED', 'CANCELLED', 'EXPIRED'];

const refundSchema = new mongoose.Schema(
  {
    amountPaise: { type: Number, required: true, min: 0 },
    percent: { type: Number, required: true, min: 0, max: 100 },
    reason: { type: String, required: true },
    rainChanceUsed: { type: Number, default: null },
    rainSource: { type: String, required: true },
    rainProvider: { type: String, default: null },
    at: { type: Date, required: true },
  },
  { _id: false },
);

const bookingSchema = new mongoose.Schema(
  {
    turf: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Turf',
      required: true,
    },
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    owner: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    date: {
      type: String,
      required: true,
    },
    slotStart: {
      type: Date,
      required: true,
    },
    slotEnd: {
      type: Date,
      required: true,
    },
    pricePaise: {
      type: Number,
      required: true,
      min: 1,
    },
    status: {
      type: String,
      required: true,
      enum: BOOKING_STATUSES,
    },
    isActive: {
      type: Boolean,
      required: true,
    },
    isSelfBooking: {
      type: Boolean,
      required: true,
      default: false,
    },
    rainChanceAtBooking: {
      type: Number,
      default: null,
    },
    rainProvider: {
      type: String,
      default: null,
    },
    refund: {
      type: refundSchema,
      default: null,
    },
    holdExpiresAt: {
      type: Date,
      default: null,
    },
    confirmedAt: {
      type: Date,
      default: null,
    },
    cancelledAt: {
      type: Date,
      default: null,
    },
    cancelledBy: {
      type: String,
      enum: ['USER', 'OWNER'],
      default: null,
    },
    cancelReason: {
      type: String,
      default: null,
      maxlength: 200,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  },
);

// Partial unique index: guarantees at most one HELD or CONFIRMED booking per (turf, slotStart).
bookingSchema.index(
  { turf: 1, slotStart: 1 },
  {
    unique: true,
    partialFilterExpression: { isActive: true },
  },
);
bookingSchema.index({ user: 1, slotStart: -1 });
bookingSchema.index({ owner: 1, status: 1, slotStart: -1 });
bookingSchema.index({ turf: 1, date: 1, isActive: 1 });
bookingSchema.index({ status: 1, holdExpiresAt: 1 });

export const Booking = mongoose.model('Booking', bookingSchema);
