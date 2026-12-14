# TurfUp — Weather-Aware Turf Booking & Rain-Check Platform

**Live Frontend:** `<pending Vercel deploy URL>` · **Live API:** `<pending Render deploy URL>`

TurfUp is a MERN stack sports turf discovery and booking platform built around **database-enforced concurrency**, **fail-open weather intelligence**, and **pure-function rain-check refunds**.

---

## Features

- **Turf Listings & Server-Side Geocoding**: Owners list turfs with sport, opening hours (`HH:00`), and INR pricing (stored in integer paise). Addresses are geocoded server-side via Nominatim (with 1.1s throttling, caching, and optional Geoapify fallback). Only the owner can edit or delete (`403 FORBIDDEN` otherwise).
- **Near-Me Discovery (`2dsphere` + `$geoNear`)**: Players search by name/locality, filter by sport, or use browser GPS (with manual area geocoding fallback) sorted nearest-first by MongoDB.
- **5-Minute Atomic Slot Hold & Double-Booking Guard**: Clicking a slot acquires a `HELD` booking (`holdExpiresAt = now + 5m`) with server-skew-corrected countdown. Expired holds are released lazily at read and write time; direct `POST /api/bookings` also remains available.
- **Fail-Open Open-Meteo Weather Integration**: Hourly forecasts load on a dedicated endpoint (`GET /api/turfs/:id/weather`) in parallel with slots, cached by rounded `(lat, lng)` coordinates with in-flight deduplication, timeouts, 3-failure circuit back-off, and stale-if-error fallback. Weather failures never block bookings.
- **Transparent Rain-Check Refunds**: Server-side refund quotes preview exact integer paise amounts (`EARLY_CANCEL`, `RAIN_CHECK`, `LATE_CANCEL`), and atomic conditional updates protect against double cancellations, clock-skew quote shifts (`409 QUOTE_CHANGED`), and started slots (`409 SLOT_STARTED`).
- **Owner Console**: MongoDB aggregation computes per-turf and total **gross**, **refunded**, and **net** revenue across `CONFIRMED` and `CANCELLED` bookings (`HELD` and `EXPIRED` excluded).

---

## Tech Stack & Third-Party APIs

| Layer | Technology | Rationale & Failure Handling |
|---|---|---|
| **Frontend** | React 19 + Vite + React Router + GSAP + Lenis + Three.js WebGL Dither Shaders | Crisp SPA with custom ordered Bayer dither hero/banners and `#66CDAA` cursor/bracket motion |
| **Backend** | Node.js + Express + Zod + Luxon + Helmet + Rate Limit | Layered routes → controllers → services → models; strict input schemas; IANA turf timezone math |
| **Database** | MongoDB + Mongoose (`sanitizeFilter: true` + `mongoose.trusted`) | Partial unique index on `(turf, slotStart)` arbitrates simultaneous writes |
| **Geocoding** | Nominatim (`openstreetmap.org`) + optional Geoapify fallback | Free, no key required; enforces `User-Agent`, 1.1s promise-chain throttle, cache, 5s abort timeout (`422 ADDRESS_NOT_FOUND` / `503 GEOCODER_UNAVAILABLE`) |
| **Weather** | Open-Meteo (`api.open-meteo.com`) | Free 16-day hourly `precipitation_probability` with `timezone=auto`; 2.5s timeout (1.5s on booking/cancel), 30m cache, 6h stale fallback, `WEATHER_MODE=mock` switch |
| **Tests** | Vitest + Supertest + `mongodb-memory-server` | Isolated in-memory MongoDB with startup index verification and stubbed `fetch` |

---

## Local Setup

### Prerequisites
- Node.js 20+
- MongoDB running locally (or MongoDB Atlas connection string)

### 1. Server
```bash
cd server
npm install
cp .env.example .env
# Edit .env with MONGODB_URI and a 32+ char JWT_SECRET
npm run seed    # Optional: seeds owner@demo.com, player@demo.com, player2@demo.com (DemoPassword123!)
npm run dev     # Starts API on http://localhost:4000
```

### 2. Client
```bash
cd client
npm install
cp .env.example .env
npm run dev     # Starts Vite on http://localhost:5173
```

---

## Deploying on Render (Docker, No Blueprint)

The root [Dockerfile](Dockerfile) and [.dockerignore](.dockerignore) build both the Vite frontend and Express backend into a single container (Express serves `/api/*`, `/health`, and the built SPA from `client/dist`):

1. On Render, click **New + → Web Service** and connect this GitHub repo.
2. Leave **Root Directory** blank (repo root). Render detects `Dockerfile` and sets **Language: Docker**.
3. Set **Health Check Path** to `/health`.
4. Add environment variables:
   - `MONGODB_URI`: your MongoDB Atlas connection string (e.g. `.../turfup`)
   - `JWT_SECRET`: random secret at least 32 characters long
   - `GEOCODER_USER_AGENT`: `TurfUp/1.0 (your-email@example.com)`
   - Optional: `WEATHER_MODE` (`live` or `mock`), `CLIENT_ORIGIN` (only needed if also hosting a separate frontend on Vercel)
5. Deploy! To seed demo accounts against Atlas once deployed, run `MONGODB_URI="<atlas-uri>" JWT_SECRET="<secret>" npm run seed` inside `server/` (or via Render Shell).

---

## Environment Variables

See [server/.env.example](server/.env.example) and [client/.env.example](client/.env.example) for the complete list:

- **Server**: `NODE_ENV`, `PORT`, `MONGODB_URI`, `JWT_SECRET` (min 32 chars), `JWT_EXPIRES_IN`, `BCRYPT_ROUNDS`, `CLIENT_ORIGIN`, `GEOCODER_USER_AGENT`, `GEOCODER_COUNTRY_CODES`, `GEOAPIFY_API_KEY`, `WEATHER_BASE_URL`, `WEATHER_MODE` (`live` | `mock`), `WEATHER_TIMEOUT_MS`, `WEATHER_CACHE_TTL_MIN`, `WEATHER_STALE_MAX_HOURS`, `RAIN_THRESHOLD`, `HOLD_MINUTES`, `MAX_ADVANCE_DAYS`, `MAX_ACTIVE_HOLDS_PER_USER`, `DEFAULT_TIMEZONE`.
- **Client**: `VITE_API_URL`.

---

## Data Model & Partial Unique Index

### Collections
- **User**: `_id`, `name`, `email` (unique, lowercased), `passwordHash` (`select: false`), `createdAt`.
- **Turf**: `_id`, `owner` (ref `User`), `name`, `sport`, `address`, `geocodedAddress`, `location` (`GeoJSON Point [lng, lat]`, `2dsphere` index), `pricePerHourPaise`, `openTime`, `closeTime`, `timezone`, `isActive`, timestamps.
- **Booking**: `_id`, `turf`, `user`, `owner` (denormalized for fast owner aggregations), `date` (turf-local `YYYY-MM-DD`), `slotStart` (UTC `Date`), `slotEnd` (UTC `Date`), `pricePaise` (booking-time snapshot), `status` (`HELD | CONFIRMED | CANCELLED | EXPIRED`), `isActive` (`true` iff `HELD` or `CONFIRMED`), `rainChanceAtBooking`, `refund` (`{ amountPaise, percent, reason, rainChanceUsed, rainSource, at }`), `holdExpiresAt`, `confirmedAt`, `cancelledAt`.

### Why the Partial Unique Index Works
```js
bookingSchema.index(
  { turf: 1, slotStart: 1 },
  { unique: true, partialFilterExpression: { isActive: true } },
);
```
`occupySlot` never performs a "find-then-insert" check (which has an inherent race window). Instead, it inserts directly and relies on MongoDB's unique partial index to serialize concurrent requests across any number of server instances: one succeeds (`201`) and all competing requests catch duplicate-key error `11000` (`409 SLOT_TAKEN`). When a booking is cancelled or a hold expires (`isActive: false`), it drops out of the partial index so the slot becomes bookable again while preserving audit history. On startup, `connectDb` awaits `Model.init()` for every model and aborts boot if this index is missing.

---

## Refund Rules & Boundaries

| Condition | Refund | Reason Code |
|---|---|---|
| Cancelled `>= 24h00m` before `slotStart` | **100%** | `EARLY_CANCEL` |
| Cancelled `< 24h` before `slotStart`, rain chance `>= 60%` | **100%** | `RAIN_CHECK` |
| Cancelled `< 24h` before `slotStart`, rain chance `< 60%` or unavailable | **50%** | `LATE_CANCEL` |
| `now >= slotStart` (inclusive) | **Blocked (`409`)** | `SLOT_STARTED` |

**Weather fallback chain at cancel time (only when `< 24h` away):**
1. Live or fresh-cached Open-Meteo forecast (1500 ms timeout) → `live`
2. Stale cache up to `WEATHER_STALE_MAX_HOURS` (6h) → `cache`
3. Forecast captured at booking (`rainChanceAtBooking`) → `booking_snapshot`
4. Unavailable (`null`) → `unknown` (50% rule applied and explained in message)

**Owner Revenue Definition:**
Over `CONFIRMED` and `CANCELLED` bookings only (`HELD` and `EXPIRED` excluded):
- **Gross**: sum of `pricePaise`
- **Refunded**: sum of `refund.amountPaise`
- **Net**: `Gross - Refunded` (kept booking = 100%, rain check = 0%, late cancel = 50%)

---

## Key Edge Cases & Decisions

### Edge cases handled
- **Daylight saving:** slots are generated by stepping real elapsed hours from the opening instant, so 23-hour and 25-hour days produce 23 and 25 slots (verified with `Europe/London` tests). Bookings identify slots by the UTC `slotStart` instant; an `HH:00` string that occurs twice is rejected with `422 AMBIGUOUS_LOCAL_TIME` and disambiguating options.
- **Changing opening hours:** the edit is applied, verified against future confirmed bookings and unexpired holds, and reverted with `409 TURF_HAS_BOOKINGS` if it would strand any. `occupySlot` also re-checks the turf's hours and active flag right after inserting and rolls back any overlapping booking.
- **Owner cancellation:** an owner can cancel a future confirmed booking via `POST /api/owner/bookings/:id/cancel`, always granting a 100% refund (`OWNER_CANCELLED`). Owner and player cancellations share the atomic `status: 'CONFIRMED'` + `slotStart > now` filter guard, so they cannot both succeed.
- **Self-bookings:** an owner may book their own turf. These are flagged `isSelfBooking: true`, reported separately in `/api/owner/summary`, and can be excluded via `?excludeSelf=true`.
- **Times and timezones:** every slot time is displayed in the turf's timezone (`fmtTurfTime`) and labelled when it differs from the browser's local timezone.

### Decisions
- **Overlapping bookings are allowed.** One user can hold or book the same hour at several turfs (per-user active hold cap of 3 still applies). Enforcing otherwise would require a second unique index on `(user, slotStart)`.
- **Forecast-driven refunds are by design.** Rain checks evaluate the forecast at cancellation time, so if rain probability reaches `>= 60%` within 24 hours of a slot, players can cancel for a 100% refund (owners are informed on the turf form).
- **Revenue is net of refunds and can change retroactively.** `Net = Gross - Refunded`. Example for four ₹500 bookings:

  | Booking | Gross | Refunded | Net |
  |---|---|---|---|
  | Kept | ₹500 | ₹0 | ₹500 |
  | Cancelled early (100%) | ₹500 | ₹500 | ₹0 |
  | Cancelled late (50%) | ₹500 | ₹250 | ₹250 |
  | Cancelled by owner (100%) | ₹500 | ₹500 | ₹0 |
  | **Total** | **₹2,000** | **₹1,250** | **₹750** |

  A booking's contribution to past totals changes if it is later cancelled.

| Edge Case | Handling |
|---|---|
| Simultaneous clicks / 20 parallel requests | Direct `Booking.create`, partial unique index catches `11000` → `409 SLOT_TAKEN` |
| Hold expiry while server sleeps | Lazy expiry on slot read, hold count check, and `occupySlot` + memory filter |
| Double cancel or cancel after slot start | Atomic `findOneAndUpdate` with `status: 'CONFIRMED'` and `slotStart > now` in filter |
| Quote changes while cancel modal is open | `expectedAmountPaise` mismatch returns `409 QUOTE_CHANGED` with fresh server quote |
| Turf price updated after booking | Refunds and owner revenue use booking's snapshotted `pricePaise` |
| Shrinking turf hours / deleting turf with bookings | Blocked with `409 TURF_HAS_BOOKINGS` listing conflicting `confirmed` and `held` slots |
| Weather API down or slow | Separate endpoint always returns `200`; booking succeeds fail-open |
| Malformed ObjectIds or unknown body keys | `400 INVALID_ID` and Zod `.strict()` `400 VALIDATION_ERROR` |

---

## Tests & Concurrency Proof

Run the full Vitest suite (with `mongodb-memory-server`) and coverage report:
```bash
cd server
npm test
npm run test:coverage
```

Run the live concurrency stress script (`N` parallel booking requests with one token, asserting exactly one `201` and `N-1` `409`s):
```bash
cd server
npm run concurrency -- http://localhost:4000 player@demo.com DemoPassword123! <turfId> <YYYY-MM-DD> 18:00 20
```

---

## Known Limitations & What I Would Do Next

1. **Consecutive hours**: slots are single hours; players book each hour separately (capped at 3 concurrent active holds) with no multi-hour bundle booking.
2. **No real payment gateway or idempotency keys**: refunds are recorded in state as exact integer paise; if a network drops mid-request, "My Bookings" is the source of truth. *Next:* Razorpay/Stripe integration plus client-generated idempotency keys.
3. **JWT in `localStorage` & no email verification**: logging out does not invalidate an already-issued local JWT, and local signup does not send email verification (Google Sign-In via Clerk enforces verified Google emails). *Next:* `httpOnly` cookies + refresh tokens.
4. **No blocked maintenance dates or peak pricing**: one hourly rate per turf, and owners block dates by cancelling individual slots. *Next:* an owner-blocked slot status on the same partial unique index.
5. **Duplicate turfs & observability**: same owner could submit duplicate turf entries on double-click, and logs lack per-request correlation IDs. *Next:* unique `(owner, name, address)` guard and request-ID middleware.
6. **In-memory caches & polling**: weather/geocode caches reset on server restart (Redis in production), and slot grids poll every 30s instead of WebSockets.
7. **Repeated autumn DST hour**: on a 25-hour DST fall-back day, both occurrences of the repeated local hour share one Open-Meteo `localKey` forecast value.
8. **Atlas `0.0.0.0/0` & free-tier reconnects**: convenient for free Render hosting; *next:* VPC peering / static egress IPs.
