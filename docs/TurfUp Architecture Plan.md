# TurfUp: Architecture Plan

A build plan for the Full Stack Developer Internship Assignment: core features A–E plus all four stretch goals (turfs near me, slot hold, owner view, tests), designed in from the start rather than bolted on.

## 1. Guiding decisions

The assignment says they care about thinking, edge cases and correctness more than polish. Everything below follows from that.

- **The database enforces double-booking prevention, not application code.** A partial unique index makes a duplicate booking impossible even under simultaneous clicks.
- **Slot hold is the booking flow, not an add-on.** "Book" creates a 5-minute `HELD` booking, then "Confirm" promotes it. This also gives the natural place for the rain warning before confirmation.
- **Refund logic is one pure function** with no database or network access, so it is trivial to unit test and easy to explain.
- **Third-party APIs are treated as unreliable.** Timeouts, caching and graceful degradation everywhere. Booking must never depend on the weather API.
- **Money is stored as integer paise**, never floats. Price is snapshotted on each booking so later price edits don't change old bookings.
- **Ownership is checked in the query itself** (for example `{ _id, owner: req.user.id }`), not only in a middleware, so it is hard to forget.

## 2. System overview

```
React SPA (Vercel)
   |  HTTPS + JWT in Authorization header
   v
Express API (Render)
   |-- routes -> controllers -> services
   |-- services/geocoding  -> Nominatim (OSM)
   |-- services/weather    -> Open-Meteo (+ in-memory cache)
   |-- services/booking, slots, refund (pure)
   |-- jobs/holdSweeper (cleanup only, not needed for correctness)
   v
MongoDB Atlas M0
   users | turfs | bookings
```

Layering rule: controllers parse and validate input and shape the response; services hold business logic; models hold schema and indexes. Third-party calls only ever happen inside `services/`.

## 3. Tech choices

**Backend:** Node 20, Express, Mongoose, zod (validation), bcrypt, jsonwebtoken, helmet, cors, express-rate-limit, luxon (timezones), geo-tz (timezone from coordinates), axios with timeouts.

**Frontend:** React with Vite, React Router, a small fetch wrapper, plain CSS or a light library. No heavy state library is needed: an `AuthContext` plus page-level state is enough.

**Testing:** Vitest or Jest, supertest, mongodb-memory-server, and either nock or a mocked HTTP client for the third-party APIs.

### Geocoding: Nominatim (OpenStreetMap)

- Free, no API key, converts a free-text address to lat/lng.
- Usage policy: roughly 1 request per second, a valid `User-Agent` header identifying your app is mandatory, and results should be cached. Geocoding only happens when an owner adds or edits a turf, so volume is tiny.
- Wrap it behind a `geocode(address)` interface so the provider can be swapped (for example Geoapify or LocationIQ, which have free tiers with keys) without touching callers. Mention this in the walkthrough.
- Always check the current usage policy when you implement; read the docs rather than trusting this summary.

### Weather: Open-Meteo

- Free, no API key for non-commercial use, hourly `precipitation_probability` field, forecasts up to about 16 days ahead.
- Call with `timezone=auto` so hourly timestamps come back in the turf's local time, which makes matching slots to hours trivial.
- One request returns up to 16 days of hours for a location, so fetch once per location and serve every date from that cached response.

## 4. Data model

### users

- `_id`, `name`, `email` (unique, lowercased), `passwordHash`, `createdAt`

### turfs

- `_id`, `owner` (ref user), `name`, `sport`, `address`
- `location`: GeoJSON `{ type: 'Point', coordinates: [lng, lat] }`
- `timezone` (IANA string, derived from coordinates with geo-tz, default `Asia/Kolkata`)
- `pricePerHourPaise` (integer)
- `openHour`, `closeHour` (integers 0–23 and 1–24 in the turf's local time; whole hours only, validated so `openHour < closeHour`)
- `isActive` (soft delete), `createdAt`, `updatedAt`
- Indexes: `{ location: '2dsphere' }`, `{ owner: 1 }`, `{ sport: 1 }`

### bookings

- `_id`, `turf`, `user`, `owner` (denormalized from the turf so owner queries need no join)
- `slotStart`, `slotEnd` (UTC `Date`), `localDate` (`YYYY-MM-DD` in the turf's timezone)
- `status`: `HELD | CONFIRMED | CANCELLED | EXPIRED`
- `isActive` (boolean: true for `HELD` and `CONFIRMED`, false otherwise)
- `pricePaise` (snapshot at hold time)
- `holdExpiresAt`, `confirmedAt`, `cancelledAt`
- `rainAtBooking`: `{ probability, fetchedAt, source }` (nullable)
- `refund`: `{ percent, amountPaise, reason, rainProbabilityUsed, rainSource }` (set on cancel)
- Indexes:
  - **Unique partial:** `{ turf: 1, slotStart: 1 }` with `partialFilterExpression: { isActive: true }`. This is the double-booking guard.
  - `{ user: 1, slotStart: -1 }` for "my bookings"
  - `{ owner: 1, slotStart: -1 }` for the owner view
  - `{ turf: 1, localDate: 1 }` for slot listing

Why a boolean `isActive` instead of filtering on status: partial index expressions are limited, and a simple equality on a boolean is the most portable. Cancelled and expired bookings stay in the collection as history, but stop blocking the slot.

Slots are **not stored**. They are computed from the turf's hours for a date, then overlaid with active bookings. That avoids thousands of pre-generated rows and any drift when an owner changes hours.

## 5. Core logic

### 5.1 Slot generation

1. Input: turf, `date` (`YYYY-MM-DD`). Validate the format and reject dates in the past or beyond a booking horizon (for example 30 days).
2. Using Luxon in `turf.timezone`, generate one slot per hour from `openHour` to `closeHour`. Convert each start to a UTC instant.
3. Fetch active bookings for `{ turf, localDate }` where either `status = CONFIRMED`, or `status = HELD` and `holdExpiresAt > now`.
4. Mark each slot: `FREE`, `BOOKED`, `HELD` (by someone else, shown as unavailable), `HELD_BY_YOU` (with the remaining seconds), or `PAST` (start time already gone).
5. Never expose other users' identities in this response.

### 5.2 Double-booking prevention

The hold request does this:

1. Validate that `slotStart` is a real slot of this turf (on the hour, within opening hours, in the future).
2. **Lazy expiry:** run `updateOne({ turf, slotStart, status: 'HELD', holdExpiresAt: { $lt: now } }, { $set: { status: 'EXPIRED', isActive: false } })`. This frees the slot if a previous hold lapsed.
3. `insert` a new booking with `status: 'HELD'`, `isActive: true`, `holdExpiresAt: now + 5 min`.
4. If the insert throws duplicate key error `E11000`, respond `409 SLOT_TAKEN`.

Why this is safe: if two users click at the same instant, both inserts reach MongoDB, and the unique partial index lets exactly one through. Steps 2–3 are not atomic together, but they don't need to be: the sweep is idempotent and the index is the single arbiter. No application-level lock, no check-then-insert race.

Confirm is a single atomic conditional update:

```
findOneAndUpdate(
  { _id, user: req.user.id, status: 'HELD', holdExpiresAt: { $gt: now } },
  { $set: { status: 'CONFIRMED', confirmedAt: now }, $unset: { holdExpiresAt: 1 } }
)
```

If it returns null, the hold expired or was released, so respond `409 HOLD_EXPIRED` and let the user try again. Release hold is the same pattern, setting `status: 'EXPIRED'` and `isActive: false`.

**Abuse guard:** limit each user to a small number of simultaneous active holds (for example 3) so nobody can lock up a whole turf's evening.

**Sweeper job:** a `setInterval` every minute marks expired holds as `EXPIRED`. This is housekeeping only. Correctness never depends on it, which matters because Render's free tier sleeps and the job won't run while asleep.

### 5.3 Weather service

- `getHourlyRain(lat, lng)` returns a map keyed by local `YYYY-MM-DDTHH:00` to rain probability.
- Cache key is lat/lng rounded to 2 decimals. TTL 30 minutes. Coalesce in-flight requests so ten simultaneous slot views cause one upstream call.
- Timeout of about 2.5 seconds. On failure, serve stale cache if any exists, otherwise return `null`.
- Result shape per slot: `{ status: 'ok' | 'unavailable' | 'out_of_range', probability, fetchedAt }`. Dates beyond the forecast window are `out_of_range`, not an error.
- **Slots and weather are separate endpoints.** The UI renders slots immediately and fills in rain badges when the weather call returns. A slow weather API never blocks the page or a booking.
- On hold creation the server makes one best-effort weather lookup (same timeout) and stores it as `rainAtBooking`. If it fails, the hold still succeeds with `rainAtBooking: null`.

**Rain warning before confirmation:** the hold response includes `rain: { probability, highRain: probability >= 60 }`. The confirm screen shows a clear warning when `highRain` is true. If the weather is unknown, the screen says so and still allows confirmation. Optionally the server requires `acknowledgeRain: true` on confirm only when it has data showing high rain, which proves the warning was shown.

### 5.4 Refund calculation (pure function)

```
computeRefund({ now, slotStart, pricePaise, rainProbability, rainThreshold = 60 })
  if now >= slotStart                    -> not cancellable (409 SLOT_STARTED)
  hoursBefore = (slotStart - now) / 1h
  if hoursBefore >= 24                   -> 100%, reason 'EARLY_CANCELLATION'
  else if rainProbability >= threshold   -> 100%, reason 'RAIN_CHECK'
  else                                   -> 50%,  reason 'LATE_CANCELLATION'
  amountPaise = Math.round(pricePaise * percent / 100)
```

Decisions to state out loud in the walkthrough:

- Exactly 24 hours before counts as 100% (the boundary is inclusive). Exactly 60% rain counts as high.
- The rain figure used for the refund is the **freshest available at cancel time**. Fallback order: live or cached forecast, then `rainAtBooking`, then unknown. If unknown, the standard 50% applies, and the response says plainly that rain data was unavailable so the user can see why.
- Percent, amount, reason and the rain figure used are all stored on the booking, so the outcome is auditable later.

**Cancel flow with a quote:**

1. `GET /bookings/:id/cancel-quote` returns `{ percent, refundAmountPaise, reason, rainProbability, rainSource }`. The UI shows this before the user confirms.
2. `POST /bookings/:id/cancel` sends `expectedRefundPaise`. The server recomputes. If the amount differs (the forecast changed, or the 24-hour boundary passed while the dialog was open), it returns `409 QUOTE_CHANGED` with the new quote instead of silently refunding a different amount.
3. The cancel itself is an atomic conditional update on `{ _id, user, status: 'CONFIRMED' }`, so double-clicking cancel can't process twice.

Held-but-unconfirmed bookings are released through the release endpoint, not cancel, and carry no refund.

### 5.5 Ownership and authorization

- `requireAuth` middleware verifies the JWT and attaches `req.user`.
- Turf update and delete query `{ _id, owner: req.user.id }`. Not found or not yours returns 404 or 403 consistently.
- Booking reads, cancel, confirm and release all include `user: req.user.id` in the query. Someone else's booking returns 404, so existence isn't leaked.
- Owner endpoints filter by `owner: req.user.id`.
- Never trust `owner`, `user`, `pricePaise` or `status` from the request body. They are always derived server-side.

### 5.6 Turf edit edge cases

- Changing the address re-runs geocoding; unchanged address skips it.
- Changing opening hours is rejected with `409` if any future active booking would fall outside the new hours, listing the conflicts.
- Price changes affect only future bookings (old bookings keep their snapshot).
- Delete is a soft delete (`isActive: false`) and is blocked while future active bookings exist.
- If the geocoder is down, create or edit fails with a clear `502 GEOCODING_UNAVAILABLE` message and the form keeps the user's input. Optionally accept manually entered lat/lng as a fallback.

## 6. API surface

All responses use a consistent error shape: `{ error: { code, message, details? } }`.

**Auth**

- `POST /api/auth/signup`, `POST /api/auth/login`, `GET /api/auth/me`

**Turfs**

- `GET /api/turfs` with optional `lat`, `lng`, `radiusKm`, `sport`, `q`. When coordinates are given, uses `$geoNear` and returns `distanceKm`, sorted nearest first. Otherwise sorted by newest. Paginated.
- `GET /api/turfs/mine`, `GET /api/turfs/:id`
- `POST /api/turfs`, `PATCH /api/turfs/:id`, `DELETE /api/turfs/:id` (owner only)
- `GET /api/turfs/:id/slots?date=`
- `GET /api/turfs/:id/weather?date=`

**Bookings**

- `POST /api/bookings/hold` with `{ turfId, slotStart }`
- `POST /api/bookings/:id/confirm` with `{ acknowledgeRain? }`
- `DELETE /api/bookings/:id/hold`
- `GET /api/bookings/mine`
- `GET /api/bookings/:id/cancel-quote`
- `POST /api/bookings/:id/cancel` with `{ expectedRefundPaise }`

**Owner**

- `GET /api/owner/bookings?turfId=&status=&from=&to=`
- `GET /api/owner/summary` returns per-turf and total revenue

**Helper**

- `GET /api/geocode?q=` used only by "turfs near me" when the browser location is denied
- `GET /health` for uptime pings

## 7. Owner view and revenue

Revenue definition (state it in the README): for bookings in `CONFIRMED` or `CANCELLED`, the owner earns `pricePaise - refund.amountPaise`. A confirmed booking is the full price, a rain-check cancellation is zero, and a late cancellation is half. `HELD` and `EXPIRED` bookings never count.

Implement it with one aggregation on `bookings` filtered by `owner`, grouped by turf, using the denormalized `owner` field (no `$lookup`). Return both **gross confirmed** and **net after refunds** so the numbers are explainable.

## 8. Turfs near me

- The frontend asks for browser geolocation. If granted, it calls `GET /api/turfs?lat&lng`.
- If denied or unavailable, it shows a text box, which calls `/api/geocode` and then repeats the same query.
- The backend uses `$geoNear` on the 2dsphere index, so the distance sort is done by the database. Remember the GeoJSON order is `[lng, lat]`, the classic bug to avoid.
- Include a radius filter and show distance on each card.

## 9. Project structure

```
turfup/
  README.md
  server/
    src/
      config/        env.js, db.js
      models/        User.js, Turf.js, Booking.js
      middleware/    auth.js, validate.js, errorHandler.js, rateLimit.js
      routes/        auth.js, turfs.js, bookings.js, owner.js, geocode.js
      controllers/   (thin: parse, call service, respond)
      services/
        geocoding.js
        weather.js
        slots.js
        bookingService.js
        refund.js          <- pure function
      jobs/          holdSweeper.js
      utils/         time.js, errors.js, money.js
      app.js, server.js
    tests/           refund.test.js, booking.concurrency.test.js, ...
    scripts/         seed.js
  client/
    src/
      api/           client.js (fetch wrapper, attaches token, handles 401)
      context/       AuthContext.jsx
      pages/         Login, Signup, Turfs, TurfDetail, MyBookings, MyTurfs, TurfForm, OwnerDashboard
      components/    SlotGrid, SlotCard, BookingConfirmModal, CancelModal, HoldCountdown, RainBadge
      hooks/         useGeolocation, useCountdown
```

## 10. Frontend behaviour

- **Turf detail:** date picker, slot grid rendered immediately, rain badges fill in when the weather call returns. A weather failure shows a neutral "forecast unavailable" and nothing else changes.
- **Book:** click creates a hold, opens the confirm modal with price, rain warning (if high), and a live countdown from `holdExpiresAt`. When the countdown hits zero the modal closes and the slot list refreshes. Closing the modal releases the hold.
- **Conflict handling:** `409 SLOT_TAKEN` shows "someone just booked this" and refreshes the grid. Slot grids also poll gently (about every 30 seconds) so stale data self-heals.
- **My bookings:** each row shows status and a Cancel button that opens a modal with the server's refund quote (percent, amount, reason). Started slots have no Cancel button, and the server enforces it too.
- **Owner pages:** My turfs (edit, add), owner dashboard with bookings table and revenue.
- **Auth:** token in `localStorage`, attached as a Bearer header, 401 clears it and redirects. Protected routes wrap the pages that need login.

## 11. Testing plan (the stretch goal they weight most)

**Refund unit tests (pure function, many cases):**

- 48h, exactly 24h, 23h59m before: 100% / 100% / 50% when dry
- Under 24h with rain 59 / 60 / 90: 50% / 100% / 100%
- 24h+ with heavy rain: still 100%
- Slot already started, and exactly at start time: rejected
- Unknown rain data under 24h: 50% with the "rain data unavailable" reason
- Rounding of odd prices to integer paise

**Integration tests (supertest + mongodb-memory-server):**

- **Concurrency:** fire 20 parallel `hold` requests from different users for one slot with `Promise.all`; exactly 1 succeeds, 19 return `409`; the collection has exactly one active booking.
- Hold expiry: set `holdExpiresAt` into the past, then another user can hold the slot, and the old user's confirm returns `HOLD_EXPIRED`.
- Confirm and cancel idempotency (double cancel yields one refund record).
- Cancel after a slot starts is rejected.
- `QUOTE_CHANGED` when the expected refund differs.
- Authorization: user B cannot edit user A's turf, cancel A's booking, or see A's owner data.
- Weather degradation: mocked weather timeout and 500 still allow hold and confirm, and slots still load.
- Slot generation for an opening 06:00 / closing 22:00 turf gives 16 slots; past slots are marked `PAST`.

Use a `WEATHER_PROVIDER=mock` environment switch for tests and for demo day, so you can show the rain-check refund on demand. It is environment-only and never exposed through a public request.

## 12. Deployment

- **MongoDB Atlas M0:** create the cluster and a DB user. Render free instances have no static IP, so allow `0.0.0.0/0` and say in the README that you'd restrict it in production.
- **Render (backend):** web service from the repo's `server` directory. Set `MONGODB_URI`, `JWT_SECRET`, `CLIENT_ORIGIN`, `GEOCODER_USER_AGENT`, `NODE_ENV`. Health check path `/health`.
- **Vercel (frontend):** root `client`, env `VITE_API_URL`, plus a `vercel.json` rewrite sending all routes to `index.html` so React Router deep links work.
- **CORS:** allow only `CLIENT_ORIGIN`.
- **Cold starts:** Render's free tier sleeps after inactivity and the first request can take about a minute. Ping `/health` just before the demo, or set up a free uptime monitor. Have the frontend show a "waking up the server" message after a few seconds, rather than a blank screen.
- **Deploy early.** Get an empty "hello" full-stack deployment live in the first hour. A broken deploy discovered at the end is the most common way this assignment fails, and a local-only submission isn't reviewed.
- **Seed script:** two users, a few turfs near known coordinates, and sample bookings, so the live app demos instantly.

## 13. Build order and push checkpoints

The session length isn't stated, so these are relative phases. Push at the end of each phase at minimum, and also whenever a chunk works, since the brief requires a push at least every hour.

1. **Scaffold and deploy:** repo, server and client skeletons, Atlas connection, health route, Render and Vercel live, CORS working. *Push.*
2. **Auth:** signup, login, JWT middleware, error handler, protected route on the client. *Push.*
3. **Turfs:** model with 2dsphere index, geocoding service, create, list, detail, owner-only edit. *Push.*
4. **Slots and booking core:** slot generation, partial unique index, hold, confirm, release, slot grid UI. Write the concurrency test right away. *Push.*
5. **Weather:** Open-Meteo service with cache and timeout, weather endpoint, rain badges, confirm-screen warning, degradation test. *Push.*
6. **Cancellation and refunds:** pure `computeRefund` with its tests first, then quote and cancel endpoints and modal. *Push.*
7. **Stretch features:** turfs near me with `$geoNear`, owner bookings and revenue, hold sweeper and countdown polish. *Push.*
8. **Hardening and docs:** remaining tests, rate limiting, input validation sweep, seed script, README, final deploy check. *Push.*

If time runs short, protect this priority order: end-to-end core flow and deploy, then double-booking and refund correctness with tests, then ownership checks, then the other stretch goals. Cut visual polish first.

## 14. Edge case checklist

- Two simultaneous holds on one slot (unique index)
- Hold expires while the user sits on the confirm screen (`HOLD_EXPIRED`, UI refresh)
- User confirms in a second tab after releasing in the first
- Booking a slot that already started, or a date in the past
- `slotStart` that isn't on the hour or is outside opening hours
- Weather API timeout, 5xx, rate limit, or empty response
- Date beyond the forecast window (`out_of_range`, not an error)
- Exactly 24h and exactly 60% boundaries
- Cancel dialog open across the 24-hour boundary (`QUOTE_CHANGED`)
- Double cancel, cancelling someone else's booking, cancelling a started slot
- Owner shrinking hours or deleting a turf that has future bookings
- Geocoder returns no results or an ambiguous address
- Duplicate email on signup, wrong password, expired token
- Turf timezone differing from the server's (all slot math goes through Luxon with the turf's zone)

## 15. Demo and walkthrough plan

Roughly in this order:

1. Sign up as an owner, add a turf (show the geocoded coordinates), see "turfs near me".
2. As a second user, open the turf, show slots and rain badges, click Book, show the hold countdown and rain warning, confirm.
3. **Double-booking proof:** two browser windows click the same slot; one wins, the other gets a friendly message. Then show the concurrency test and the unique index in code.
4. Cancel a booking in each refund bucket (24h+, under 24h dry, under 24h rainy) and show the quoted amount matching the stored refund. Use the mock weather provider to force rain.
5. Show the owner dashboard and explain the revenue definition.
6. Code walkthrough: `Booking` model indexes, `bookingService.hold`, `refund.js` and its tests, `weather.js` caching and fallback, the ownership-scoped queries.

Phrases worth rehearsing: "the database is the source of truth for uniqueness", "weather is advisory, so it can never block booking", "refund is a pure function, so every rule is a test case".

## 16. README outline

- Live URL (frontend and backend), prominently at the top
- Local setup: prerequisites, `.env.example`, install, seed, run both apps, run tests
- Architecture overview (the diagram above) and API list
- **Data model:** collections, key fields, the partial unique index and why
- Decisions: refund boundaries, rain threshold, revenue definition, third-party API choices and their limits
- **Known limitations and what I'd do with more time**

## 17. Known limitations to state honestly

- No real payments, so refunds are state and a number only (as the brief allows)
- JWT in `localStorage` is exposed to XSS; httpOnly cookies are better but are awkward across separate Vercel and Render domains
- Whole-hour slots and a single timezone per turf; no overnight (past-midnight) opening hours
- Nominatim and Open-Meteo free tiers have rate and usage limits; a paid or keyed provider and a shared cache such as Redis would be the production path
- The in-memory weather cache is per-instance and is lost on restart
- Polling instead of websockets for live slot updates
- Atlas open to all IPs for free-tier hosting convenience
- No email verification, password reset, or booking notifications
