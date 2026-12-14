import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { DateTime } from 'luxon';
import { env } from '../src/config/env.js';
import { connectDb } from '../src/config/db.js';
import { User } from '../src/models/User.js';
import { Turf } from '../src/models/Turf.js';
import { Booking } from '../src/models/Booking.js';

const DEMO_PASSWORD = 'DemoPassword123!';

async function upsertUser({ name, email, passwordHash }) {
  return User.findOneAndUpdate(
    { email },
    { $setOnInsert: { name, email, passwordHash } },
    { upsert: true, new: true },
  );
}

async function upsertTurf({ owner, name, ...rest }) {
  return Turf.findOneAndUpdate(
    { owner, name },
    { $set: { owner, name, ...rest, isActive: true } },
    { upsert: true, new: true },
  );
}

function buildSlotTimes({ date, hour, zone }) {
  const startDt = DateTime.fromISO(
    `${date}T${String(hour).padStart(2, '0')}:00`,
    { zone },
  );
  return {
    slotStart: startDt.toJSDate(),
    slotEnd: startDt.plus({ hours: 1 }).toJSDate(),
  };
}

async function runSeed() {
  await connectDb(env.MONGODB_URI);

  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, env.BCRYPT_ROUNDS);

  const [owner, player1, player2] = await Promise.all([
    upsertUser({
      name: 'Rohan Mehta',
      email: 'owner@demo.com',
      passwordHash,
    }),
    upsertUser({
      name: 'Aarav Sharma',
      email: 'player@demo.com',
      passwordHash,
    }),
    upsertUser({
      name: 'Neha Verma',
      email: 'player2@demo.com',
      passwordHash,
    }),
  ]);

  const turfs = await Promise.all([
    upsertTurf({
      owner: owner._id,
      name: 'Indiranagar Pitch 01',
      sport: 'Football',
      address: '100 Feet Road, Indiranagar, Bengaluru, Karnataka',
      geocodedAddress:
        '100 Feet Road, Indiranagar, Bengaluru, Karnataka 560038, India',
      location: { type: 'Point', coordinates: [77.6408, 12.9716] },
      pricePerHourPaise: 180000,
      openTime: '06:00',
      closeTime: '23:00',
      timezone: 'Asia/Kolkata',
    }),
    upsertTurf({
      owner: owner._id,
      name: 'Koramangala Box Arena',
      sport: 'Cricket',
      address: '80 Feet Road, 4th Block Koramangala, Bengaluru, Karnataka',
      geocodedAddress:
        '80 Feet Road, 4th Block Koramangala, Bengaluru, Karnataka 560034, India',
      location: { type: 'Point', coordinates: [77.6245, 12.9352] },
      pricePerHourPaise: 220000,
      openTime: '06:00',
      closeTime: '24:00',
      timezone: 'Asia/Kolkata',
    }),
    upsertTurf({
      owner: owner._id,
      name: 'Bandra Rally Courts',
      sport: 'Badminton',
      address: 'Pali Hill, Bandra West, Mumbai, Maharashtra',
      geocodedAddress:
        'Pali Hill, Bandra West, Mumbai, Maharashtra 400050, India',
      location: { type: 'Point', coordinates: [72.8362, 19.0596] },
      pricePerHourPaise: 95000,
      openTime: '06:00',
      closeTime: '22:00',
      timezone: 'Asia/Kolkata',
    }),
  ]);

  // Clear existing bookings for the seeded turfs so relative timestamps stay fresh and idempotent.
  await Booking.deleteMany({
    turf: mongoose.trusted({ $in: turfs.map((t) => t._id) }),
  });

  const zone = 'Asia/Kolkata';
  const nowDt = DateTime.now().setZone(zone);
  const yesterdayStr = nowDt.minus({ days: 1 }).toISODate();
  const in10HoursDt = nowDt.plus({ hours: 10 }).startOf('hour');
  const in10HoursDate = in10HoursDt.toISODate();
  const in10HoursHour = in10HoursDt.hour;
  const clampedInside24Hour = Math.min(Math.max(in10HoursHour, 6), 21);

  const dayPlus2Str = nowDt.plus({ days: 2 }).toISODate();
  const dayPlus3Str = nowDt.plus({ days: 3 }).toISODate();

  const pastSlot = buildSlotTimes({ date: yesterdayStr, hour: 18, zone });
  const inside24Slot = buildSlotTimes({
    date: in10HoursDate,
    hour: clampedInside24Hour,
    zone,
  });
  const earlySlot = buildSlotTimes({ date: dayPlus2Str, hour: 19, zone });
  const cancelledSlot = buildSlotTimes({ date: dayPlus3Str, hour: 18, zone });
  const expiredHoldSlot = buildSlotTimes({ date: dayPlus2Str, hour: 21, zone });

  await Booking.insertMany([
    {
      turf: turfs[0]._id,
      user: player1._id,
      owner: owner._id,
      date: dayPlus2Str,
      slotStart: earlySlot.slotStart,
      slotEnd: earlySlot.slotEnd,
      pricePaise: turfs[0].pricePerHourPaise,
      status: 'CONFIRMED',
      isActive: true,
      rainChanceAtBooking: 75,
      confirmedAt: nowDt.minus({ hours: 3 }).toJSDate(),
    },
    {
      turf: turfs[1]._id,
      user: player1._id,
      owner: owner._id,
      date: in10HoursDate,
      slotStart: inside24Slot.slotStart,
      slotEnd: inside24Slot.slotEnd,
      pricePaise: turfs[1].pricePerHourPaise,
      status: 'CONFIRMED',
      isActive: true,
      rainChanceAtBooking: 25,
      confirmedAt: nowDt.minus({ hours: 2 }).toJSDate(),
    },
    {
      turf: turfs[0]._id,
      user: player1._id,
      owner: owner._id,
      date: yesterdayStr,
      slotStart: pastSlot.slotStart,
      slotEnd: pastSlot.slotEnd,
      pricePaise: turfs[0].pricePerHourPaise,
      status: 'CONFIRMED',
      isActive: true,
      rainChanceAtBooking: 15,
      confirmedAt: nowDt.minus({ days: 2 }).toJSDate(),
    },
    {
      turf: turfs[2]._id,
      user: player2._id,
      owner: owner._id,
      date: dayPlus3Str,
      slotStart: cancelledSlot.slotStart,
      slotEnd: cancelledSlot.slotEnd,
      pricePaise: turfs[2].pricePerHourPaise,
      status: 'CANCELLED',
      isActive: false,
      rainChanceAtBooking: 80,
      confirmedAt: nowDt.minus({ hours: 5 }).toJSDate(),
      cancelledAt: nowDt.minus({ hours: 1 }).toJSDate(),
      refund: {
        amountPaise: turfs[2].pricePerHourPaise,
        percent: 100,
        reason: 'EARLY_CANCEL',
        rainChanceUsed: null,
        rainSource: 'not_needed',
        at: nowDt.minus({ hours: 1 }).toJSDate(),
      },
    },
    {
      turf: turfs[0]._id,
      user: player2._id,
      owner: owner._id,
      date: dayPlus2Str,
      slotStart: expiredHoldSlot.slotStart,
      slotEnd: expiredHoldSlot.slotEnd,
      pricePaise: turfs[0].pricePerHourPaise,
      status: 'EXPIRED',
      isActive: false,
      rainChanceAtBooking: 30,
      holdExpiresAt: null,
    },
  ]);

  console.log('Seed completed successfully.');
  console.log('Demo accounts (password:', DEMO_PASSWORD, '):');
  console.log('  Owner:   owner@demo.com');
  console.log('  Player1: player@demo.com');
  console.log('  Player2: player2@demo.com');
  console.log(
    'Turf IDs:',
    turfs.map((t) => `${t.name}=${t._id}`).join(', '),
  );

  await mongoose.connection.close();
}

runSeed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
