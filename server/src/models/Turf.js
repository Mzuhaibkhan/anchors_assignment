import mongoose from 'mongoose';

export const SPORTS = [
  'Football',
  'Cricket',
  'Badminton',
  'Basketball',
  'Tennis',
  'Other',
];

const turfSchema = new mongoose.Schema(
  {
    owner: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    sport: {
      type: String,
      required: true,
      enum: SPORTS,
    },
    address: {
      type: String,
      required: true,
      trim: true,
    },
    geocodedAddress: {
      type: String,
      required: true,
      trim: true,
    },
    location: {
      type: {
        type: String,
        enum: ['Point'],
        required: true,
        default: 'Point',
      },
      coordinates: {
        type: [Number],
        required: true,
        validate: {
          validator: (coords) =>
            Array.isArray(coords) &&
            coords.length === 2 &&
            Number.isFinite(coords[0]) &&
            Number.isFinite(coords[1]),
          message: 'Location coordinates must be [lng, lat].',
        },
      },
    },
    pricePerHourPaise: {
      type: Number,
      required: true,
      min: 1,
    },
    openTime: {
      type: String,
      required: true,
    },
    closeTime: {
      type: String,
      required: true,
    },
    timezone: {
      type: String,
      required: true,
      default: 'Asia/Kolkata',
    },
    geocodeProvider: {
      type: String,
      default: null,
    },
    geocodeCheck: {
      type: String,
      enum: ['AGREED', 'SINGLE_SOURCE', 'DISAGREED'],
      default: 'SINGLE_SOURCE',
    },
    geocodeDistanceM: {
      type: Number,
      default: null,
    },
    isActive: {
      type: Boolean,
      required: true,
      default: true,
    },
  },
  {
    timestamps: true,
  },
);

turfSchema.index({ location: '2dsphere' });
turfSchema.index({ owner: 1 });
turfSchema.index({ isActive: 1, sport: 1 });

export const Turf = mongoose.model('Turf', turfSchema);
