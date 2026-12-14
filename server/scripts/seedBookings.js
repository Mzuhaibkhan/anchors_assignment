import { createInterface } from 'node:readline';
import { stdin as input, stdout as output } from 'node:process';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { DateTime } from 'luxon';
import { env } from '../src/config/env.js';
import { connectDb } from '../src/config/db.js';
import { User } from '../src/models/User.js';
import { Turf } from '../src/models/Turf.js';
import { Booking } from '../src/models/Booking.js';
import { generateSlots } from '../src/services/slots.js';

const DEMO_PASSWORD = 'DemoPassword123!';

const SCENARIOS = [
  {
    id: 'early-cancel',
    label: 'Confirmed future booking (>=24h out) -> 100% EARLY_CANCEL preview',
    group: 'player',
    async build({ turfs, owner, player1, nowDt, pickSlot }) {
      const turf = turfs[0];
      const date = nowDt.setZone(turf.timezone).plus({ days: 2 }).toISODate();
      const slot = pickSlot({ turf, date, preferredHours: [18, 19, 20, 17, 16] });
      if (!slot) return null;
      return {
        label: this.id,
        doc: {
          turf: turf._id,
          user: player1._id,
          owner: turf.owner || owner._id,
          date,
          slotStart: slot.startUtc,
          slotEnd: slot.endUtc,
          pricePaise: turf.pricePerHourPaise,
          status: 'CONFIRMED',
          isActive: true,
          isSelfBooking: false,
          rainChanceAtBooking: 20,
          rainProvider: 'open-meteo',
          confirmedAt: nowDt.minus({ hours: 4 }).toJSDate(),
        },
      };
    },
  },
  {
    id: 'rain-check-window',
    label: 'Confirmed inside 24h with 85% rain snapshot -> RAIN_CHECK demo',
    group: 'player',
    async build({ turfs, owner, player1, nowDt, pickWindowSlot }) {
      const turf = turfs[1 % turfs.length];
      const match = pickWindowSlot({
        turf,
        nowDt,
        minHoursAhead: 2,
        maxHoursAhead: 22,
      });
      if (!match) return null;
      return {
        label: this.id,
        doc: {
          turf: turf._id,
          user: player1._id,
          owner: turf.owner || owner._id,
          date: match.date,
          slotStart: match.slot.startUtc,
          slotEnd: match.slot.endUtc,
          pricePaise: turf.pricePerHourPaise,
          status: 'CONFIRMED',
          isActive: true,
          isSelfBooking: false,
          rainChanceAtBooking: 85,
          rainProvider: 'open-meteo',
          confirmedAt: nowDt.minus({ hours: 3 }).toJSDate(),
        },
      };
    },
  },
  {
    id: 'late-cancel-window',
    label: 'Confirmed inside 24h with 15% rain snapshot -> 50% LATE_CANCEL preview',
    group: 'player',
    async build({ turfs, owner, player1, nowDt, pickWindowSlot }) {
      const turf = turfs[2 % turfs.length];
      const match = pickWindowSlot({
        turf,
        nowDt,
        minHoursAhead: 2,
        maxHoursAhead: 22,
      });
      if (!match) return null;
      return {
        label: this.id,
        doc: {
          turf: turf._id,
          user: player1._id,
          owner: turf.owner || owner._id,
          date: match.date,
          slotStart: match.slot.startUtc,
          slotEnd: match.slot.endUtc,
          pricePaise: turf.pricePerHourPaise,
          status: 'CONFIRMED',
          isActive: true,
          isSelfBooking: false,
          rainChanceAtBooking: 15,
          rainProvider: 'open-meteo',
          confirmedAt: nowDt.minus({ hours: 2 }).toJSDate(),
        },
      };
    },
  },
  {
    id: 'owner-self-booking',
    label: 'Owner self-booking (CONFIRMED, isSelfBooking: true) -> excludeSelf filter',
    group: 'owner',
    async build({ turfs, owner, nowDt, pickSlot }) {
      const turf = turfs[0];
      const date = nowDt.setZone(turf.timezone).plus({ days: 1 }).toISODate();
      const slot = pickSlot({ turf, date, preferredHours: [9, 10, 11, 16, 17] });
      if (!slot) return null;
      const turfOwnerId = turf.owner || owner._id;
      return {
        label: this.id,
        doc: {
          turf: turf._id,
          user: turfOwnerId,
          owner: turfOwnerId,
          date,
          slotStart: slot.startUtc,
          slotEnd: slot.endUtc,
          pricePaise: turf.pricePerHourPaise,
          status: 'CONFIRMED',
          isActive: true,
          isSelfBooking: true,
          rainChanceAtBooking: 10,
          rainProvider: 'open-meteo',
          confirmedAt: nowDt.minus({ hours: 5 }).toJSDate(),
        },
      };
    },
  },
  {
    id: 'owner-cancel-target',
    label: 'Confirmed Player2 booking (+3 days) -> ready for Owner Cancel modal',
    group: 'owner',
    async build({ turfs, owner, player2, nowDt, pickSlot }) {
      const turf = turfs[0];
      const date = nowDt.setZone(turf.timezone).plus({ days: 3 }).toISODate();
      const slot = pickSlot({ turf, date, preferredHours: [19, 20, 18, 17, 16] });
      if (!slot) return null;
      return {
        label: this.id,
        doc: {
          turf: turf._id,
          user: player2._id,
          owner: turf.owner || owner._id,
          date,
          slotStart: slot.startUtc,
          slotEnd: slot.endUtc,
          pricePaise: turf.pricePerHourPaise,
          status: 'CONFIRMED',
          isActive: true,
          isSelfBooking: false,
          rainChanceAtBooking: 30,
          rainProvider: 'open-meteo',
          confirmedAt: nowDt.minus({ hours: 6 }).toJSDate(),
        },
      };
    },
  },
  {
    id: 'already-owner-cancelled',
    label: 'Cancelled by owner (100% OWNER_CANCELLED refund + reason in My Bookings)',
    group: 'cancellations',
    async build({ turfs, owner, player1, nowDt }) {
      const turf = turfs[1 % turfs.length];
      const date = nowDt.setZone(turf.timezone).plus({ days: 4 }).toISODate();
      const slots = generateSlots({
        openTime: turf.openTime,
        closeTime: turf.closeTime,
        timezone: turf.timezone,
        date,
      });
      const slot = slots.find((s) => s.hour === 18) || slots[0];
      if (!slot) return null;
      const cancelledAt = nowDt.minus({ minutes: 45 }).toJSDate();
      return {
        label: this.id,
        doc: {
          turf: turf._id,
          user: player1._id,
          owner: turf.owner || owner._id,
          date,
          slotStart: slot.startUtc,
          slotEnd: slot.endUtc,
          pricePaise: turf.pricePerHourPaise,
          status: 'CANCELLED',
          isActive: false,
          isSelfBooking: false,
          rainChanceAtBooking: 15,
          rainProvider: 'open-meteo',
          confirmedAt: nowDt.minus({ hours: 10 }).toJSDate(),
          cancelledAt,
          cancelledBy: 'OWNER',
          cancelReason: 'Floodlight maintenance',
          refund: {
            amountPaise: turf.pricePerHourPaise,
            percent: 100,
            reason: 'OWNER_CANCELLED',
            rainChanceUsed: null,
            rainSource: 'not_needed',
            rainProvider: null,
            at: cancelledAt,
          },
        },
      };
    },
  },
  {
    id: 'already-late-cancelled',
    label: 'Cancelled late by Player2 (50% LATE_CANCEL refund -> net revenue demo)',
    group: 'cancellations',
    async build({ turfs, owner, player2, nowDt }) {
      const turf = turfs[0];
      const date = nowDt.setZone(turf.timezone).plus({ days: 1 }).toISODate();
      const slots = generateSlots({
        openTime: turf.openTime,
        closeTime: turf.closeTime,
        timezone: turf.timezone,
        date,
      });
      const slot = slots.find((s) => s.hour === 15) || slots[0];
      if (!slot) return null;
      const cancelledAt = nowDt.minus({ minutes: 20 }).toJSDate();
      const half = Math.floor(turf.pricePerHourPaise / 2);
      return {
        label: this.id,
        doc: {
          turf: turf._id,
          user: player2._id,
          owner: turf.owner || owner._id,
          date,
          slotStart: slot.startUtc,
          slotEnd: slot.endUtc,
          pricePaise: turf.pricePerHourPaise,
          status: 'CANCELLED',
          isActive: false,
          isSelfBooking: false,
          rainChanceAtBooking: 20,
          rainProvider: 'open-meteo',
          confirmedAt: nowDt.minus({ hours: 8 }).toJSDate(),
          cancelledAt,
          cancelledBy: 'USER',
          cancelReason: null,
          refund: {
            amountPaise: half,
            percent: 50,
            reason: 'LATE_CANCEL',
            rainChanceUsed: 20,
            rainSource: 'live',
            rainProvider: 'open-meteo',
            at: cancelledAt,
          },
        },
      };
    },
  },
  {
    id: 'live-hold',
    label: 'Active 5-minute hold by Player2 -> shows HELD slot on SlotGrid',
    group: 'holds',
    async build({ turfs, owner, player2, nowDt, pickWindowSlot }) {
      const turf = turfs[0];
      const match = pickWindowSlot({
        turf,
        nowDt,
        minHoursAhead: 1,
        maxHoursAhead: 26,
      });
      if (!match) return null;
      return {
        label: this.id,
        doc: {
          turf: turf._id,
          user: player2._id,
          owner: turf.owner || owner._id,
          date: match.date,
          slotStart: match.slot.startUtc,
          slotEnd: match.slot.endUtc,
          pricePaise: turf.pricePerHourPaise,
          status: 'HELD',
          isActive: true,
          isSelfBooking: false,
          rainChanceAtBooking: 35,
          rainProvider: 'open-meteo',
          holdExpiresAt: nowDt.plus({ minutes: 5 }).toJSDate(),
        },
      };
    },
  },
];

function parseCliArgs(argv) {
  const opts = {
    interactive: false,
    list: false,
    preset: 'all',
    turfQuery: null,
    help: false,
  };

  for (const arg of argv) {
    if (arg === '--interactive' || arg === '-i') opts.interactive = true;
    else if (arg === '--list' || arg === '-l') opts.list = true;
    else if (arg === '--help' || arg === '-h') opts.help = true;
    else if (arg.startsWith('--preset=')) opts.preset = arg.slice(9).trim();
    else if (arg.startsWith('--turf=')) opts.turfQuery = arg.slice(7).trim();
  }
  return opts;
}

function printUsage() {
  console.log(`Usage: npm run seed:bookings [-- options]

Options:
  (no args)              Add all ${SCENARIOS.length} demo booking scenarios across active turfs
  --interactive, -i      Interactively choose turf and scenarios to seed
  --preset=<name>        Filter scenarios: all | player | owner | cancellations | holds
  --turf=<idOrName>      Target a single turf by ID or partial name
  --list, -l             Print current turfs and recent bookings without modifying DB
  --help, -h             Show this help message`);
}

async function ensureDemoUsers() {
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, env.BCRYPT_ROUNDS);
  const ensure = async (name, email) =>
    User.findOneAndUpdate(
      { email },
      { $setOnInsert: { name, email, passwordHash } },
      { upsert: true, new: true },
    );

  const [owner, player1, player2] = await Promise.all([
    ensure('Rohan Mehta', 'owner@demo.com'),
    ensure('Aarav Sharma', 'player@demo.com'),
    ensure('Neha Verma', 'player2@demo.com'),
  ]);
  return { owner, player1, player2 };
}

function makeSlotPickers(activeSlotKeys, nowDt) {
  const keyFor = (turfId, startUtc) => `${turfId.toString()}:${startUtc.getTime()}`;

  const reserveIfOpen = (turf, slot, minMs, maxMs = Infinity) => {
    const ms = slot.startUtc.getTime();
    if (ms < minMs || ms > maxMs) return false;
    const key = keyFor(turf._id, slot.startUtc);
    if (activeSlotKeys.has(key)) return false;
    activeSlotKeys.add(key);
    return true;
  };

  const pickSlot = ({ turf, date, preferredHours = [] }) => {
    const slots = generateSlots({
      openTime: turf.openTime,
      closeTime: turf.closeTime,
      timezone: turf.timezone,
      date,
    });
    const minMs = nowDt.plus({ minutes: 30 }).toMillis();
    const byHour = new Map(slots.map((s) => [s.hour, s]));

    for (const h of preferredHours) {
      const candidate = byHour.get(h);
      if (candidate && reserveIfOpen(turf, candidate, minMs)) return candidate;
    }
    return slots.find((s) => reserveIfOpen(turf, s, minMs)) || null;
  };

  const pickWindowSlot = ({ turf, nowDt: nowRef, minHoursAhead, maxHoursAhead }) => {
    const minMs = nowRef.plus({ hours: minHoursAhead }).toMillis();
    const maxMs = nowRef.plus({ hours: maxHoursAhead }).toMillis();
    const dates = [
      nowRef.setZone(turf.timezone).toISODate(),
      nowRef.setZone(turf.timezone).plus({ days: 1 }).toISODate(),
    ];

    for (const date of dates) {
      const slots = generateSlots({
        openTime: turf.openTime,
        closeTime: turf.closeTime,
        timezone: turf.timezone,
        date,
      });
      for (const slot of slots) {
        if (reserveIfOpen(turf, slot, minMs, maxMs)) {
          return { date, slot };
        }
      }
    }
    return null;
  };

  return { pickSlot, pickWindowSlot };
}

function filterTurfs(allTurfs, turfQuery) {
  if (!turfQuery) return allTurfs;
  const q = turfQuery.toLowerCase();
  const matched = allTurfs.filter(
    (t) =>
      t._id.toString().toLowerCase() === q ||
      t.name.toLowerCase().includes(q),
  );
  if (matched.length === 0) {
    throw new Error(`No active turf matched "${turfQuery}".`);
  }
  return matched;
}

async function promptInteractiveSelections(allTurfs) {
  const rl = createInterface({ input, output });
  const bufferedLines = [];
  const waiters = [];
  let closed = false;

  rl.on('line', (line) => {
    if (waiters.length > 0) waiters.shift()(line);
    else bufferedLines.push(line);
  });
  rl.on('close', () => {
    closed = true;
    while (waiters.length > 0) waiters.shift()('');
  });

  const ask = (promptText) => {
    output.write(promptText);
    if (bufferedLines.length > 0) {
      return Promise.resolve(bufferedLines.shift());
    }
    if (closed) return Promise.resolve('');
    return new Promise((resolve) => waiters.push(resolve));
  };

  try {
    console.log('\nAvailable active turfs:');
    console.log('  0. All active turfs (recommended mix)');
    allTurfs.forEach((t, idx) => {
      console.log(`  ${idx + 1}. ${t.name} (${t.sport}, ${t.openTime}-${t.closeTime}, id=${t._id})`);
    });
    const turfAns = (await ask('\nSelect turf number [0]: ')).trim();
    const turfIdx = turfAns ? Number.parseInt(turfAns, 10) : 0;
    const selectedTurfs =
      turfIdx > 0 && turfIdx <= allTurfs.length
        ? [allTurfs[turfIdx - 1]]
        : allTurfs;

    console.log('\nDemo booking scenarios:');
    SCENARIOS.forEach((s, idx) => {
      console.log(`  ${idx + 1}. [${s.group}] ${s.label}`);
    });
    const scenAns = (
      await ask('\nEnter scenario numbers comma-separated or "all" [all]: ')
    )
      .trim()
      .toLowerCase();

    let selectedScenarios = SCENARIOS;
    if (scenAns && scenAns !== 'all') {
      const indices = new Set(
        scenAns
          .split(',')
          .map((n) => Number.parseInt(n.trim(), 10))
          .filter((n) => Number.isInteger(n) && n >= 1 && n <= SCENARIOS.length),
      );
      selectedScenarios = SCENARIOS.filter((_, idx) => indices.has(idx + 1));
    }

    return { selectedTurfs, selectedScenarios };
  } finally {
    rl.close();
  }
}

async function printCurrentState(turfs) {
  console.log(`\nActive turfs (${turfs.length}):`);
  for (const t of turfs) {
    console.log(
      `  - ${t.name} | id=${t._id} | ${t.sport} | ${t.openTime}-${t.closeTime} | ₹${(t.pricePerHourPaise / 100).toFixed(0)}/hr`,
    );
  }

  const bookings = await Booking.find({})
    .sort({ createdAt: -1 })
    .limit(20)
    .populate('turf', 'name timezone')
    .populate('user', 'email')
    .lean();

  console.log(`\nRecent bookings (${bookings.length} shown):`);
  for (const b of bookings) {
    const timeStr = DateTime.fromJSDate(b.slotStart, {
      zone: b.turf?.timezone || 'Asia/Kolkata',
    }).toFormat('yyyy-LL-dd HH:mm');
    const tags = [b.status];
    if (b.isSelfBooking) tags.push('SELF');
    if (b.cancelledBy) tags.push(`by:${b.cancelledBy}`);
    if (b.refund?.reason) tags.push(`${b.refund.reason}:${b.refund.percent}%`);
    console.log(
      `  - ${b._id} | ${b.turf?.name || '?'} | ${timeStr} | ${b.user?.email || '?'} | ${tags.join(' ')}`,
    );
  }
}

async function run() {
  const opts = parseCliArgs(process.argv.slice(2));
  if (opts.help) {
    printUsage();
    return;
  }

  await connectDb(env.MONGODB_URI);

  const allTurfs = await Turf.find({ isActive: true }).sort({ createdAt: 1 }).lean();
  if (allTurfs.length === 0) {
    throw new Error('No active turfs found. Run "npm run seed" or create a turf first.');
  }

  if (opts.list) {
    await printCurrentState(allTurfs);
    return;
  }

  const { owner, player1, player2 } = await ensureDemoUsers();

  let selectedTurfs = filterTurfs(allTurfs, opts.turfQuery);
  let selectedScenarios = SCENARIOS;

  if (opts.interactive) {
    const picked = await promptInteractiveSelections(allTurfs);
    selectedTurfs = picked.selectedTurfs;
    selectedScenarios = picked.selectedScenarios;
  } else if (opts.preset !== 'all') {
    selectedScenarios = SCENARIOS.filter((s) => s.group === opts.preset);
    if (selectedScenarios.length === 0) {
      throw new Error(
        `Unknown preset "${opts.preset}". Expected all | player | owner | cancellations | holds.`,
      );
    }
  }

  const existingActive = await Booking.find({ isActive: true })
    .select('turf slotStart')
    .lean();
  const activeSlotKeys = new Set(
    existingActive.map((b) => `${b.turf.toString()}:${new Date(b.slotStart).getTime()}`),
  );

  const nowDt = DateTime.now();
  const { pickSlot, pickWindowSlot } = makeSlotPickers(activeSlotKeys, nowDt);
  const turfNameById = new Map(selectedTurfs.map((t) => [t._id.toString(), t]));

  const created = [];
  for (const scenario of selectedScenarios) {
    const built = await scenario.build({
      turfs: selectedTurfs,
      owner,
      player1,
      player2,
      nowDt,
      pickSlot,
      pickWindowSlot,
    });
    if (!built) {
      console.log(`Skipped "${scenario.id}": no matching open slot within turf hours.`);
      continue;
    }
    try {
      const saved = await Booking.create(built.doc);
      created.push({ label: built.label, booking: saved });
    } catch (err) {
      if (err?.code === 11000) {
        console.log(`Skipped "${scenario.id}": slot already booked.`);
      } else {
        throw err;
      }
    }
  }

  console.log(`\nAdded ${created.length} demo booking(s):`);
  for (const item of created) {
    const turf = turfNameById.get(item.booking.turf.toString());
    const localTime = DateTime.fromJSDate(item.booking.slotStart, {
      zone: turf?.timezone || 'Asia/Kolkata',
    }).toFormat('yyyy-LL-dd HH:mm');
    console.log(
      `  [${item.label}] id=${item.booking._id} | ${turf?.name} | ${localTime} | ${item.booking.status}`,
    );
  }
  console.log(
    `\nDemo logins (${DEMO_PASSWORD}): owner@demo.com, player@demo.com, player2@demo.com`,
  );
}

run()
  .catch((err) => {
    console.error('Demo bookings seed failed:', err.message || err);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.connection.close();
    }
  });
