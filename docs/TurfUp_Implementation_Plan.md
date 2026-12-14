# TurfUp: Final Implementation Plan (3 Phases)

Full Stack Developer Internship Assignment. MERN stack, deployed, with all stretch goals (tests on booking/refund logic, owner view, turfs near me, 5-minute slot hold).

Time blocks assume a **6-hour session**. Scale every block proportionally for a different length. The hard rules from the brief: push to GitHub **at least once every hour**, a **live deployed URL** is mandatory, README with setup + live URL + data model + limitations, and a live demo followed by a code walkthrough.

---

## Contents

1. Reconciled design decisions
2. Gaps found in the earlier spec, and their fixes
3. Conventions and constants
4. Data model and indexes
5. API contract
6. How simultaneous bookings are handled
7. Phase 1: Foundation and core flows live
8. Phase 2: Weather, cancellation, refunds and tests
9. Phase 3: Stretch goals, hardening, docs and demo readiness
10. Demo, smoke test and walkthrough
11. If you fall behind: the cut list
12. Definition of done

---

## 1. Reconciled design decisions

1. **Booking flow.** Direct booking (`POST /api/bookings`, status `CONFIRMED`) ships in Phase 1 so the core flow works early. The 5-minute hold (`HELD`, then confirm) is added in Phase 3 and the UI switches to it. Both use one shared function, `occupySlot`. The schema carries `HELD`, `EXPIRED` and `holdExpiresAt` from day one, so there is no migration. The direct endpoint stays for scripts and tests.
2. **Money is integer paise** everywhere (DB and API); the unit is in the field name (`pricePaise`, `amountPaise`). The client formats rupees and multiplies by 100 in the turf form. Reason: half of an odd price must not create floats, and revenue sums must be exact.
3. **Opening hours** are strings like `06:00`, validated to be on the hour; `closeTime` may be `24:00`. Parsed once into integer hours in `utils/time.js`.
4. **Field names:** `date` (turf-local `YYYY-MM-DD`), `rainChanceAtBooking`, `refund: { amountPaise, percent, reason, rainChanceUsed, rainSource, at }`. `owner` is denormalized onto bookings so the owner view needs no join.
5. **Weather:** one Open-Meteo call per location (`forecast_days=16`), cached by `(lat 2dp, lng 2dp)`, so one upstream call serves every date a user clicks. Never one call per slot.
6. **Weather endpoint is separate** from the slots endpoint, so a slow forecast never delays the slot grid. It always answers 200 with a status field.
7. **Timezone:** default `Asia/Kolkata` from env, stored per turf, all math through Luxon in the turf's zone. No `geo-tz` dependency.
8. **Rain warning is UI-only.** The server records `rainChanceAtBooking` but never refuses a booking because of weather (fail-open is absolute).
9. **Routes:** `/api/bookings/me`, `/api/owner/turfs`, `POST /api/bookings/:id/release`.
10. **Libraries:** `bcryptjs` (pure JS, no native build issues on free hosts, cost 10), Node 20 global `fetch` with `AbortController`, no axios.

---

## 2. Gaps found in the earlier spec, and their fixes

1. **Owner revenue wording** (count non-cancelled, subtract refunds) goes negative for cancelled bookings. **Fix:** net = sum of `pricePaise - refund.amountPaise` over `CONFIRMED` and `CANCELLED` bookings. A kept booking nets full price, a rain-check cancel nets zero, a late cancel nets half. Report gross, refunded, net.
2. **Indexes may not exist when traffic arrives.** Mongoose builds indexes in the background. On a fresh database the first parallel requests can run before the unique index exists, so the concurrency test is flaky or production double-books. **Fix:** `await Model.init()` for every model before listening and before tests, then assert the partial unique index exists and abort startup if not.
3. **Floating-point refunds.** **Fix:** integer paise with `Math.round`.
4. **Cancel race with slot start.** Check-then-update leaves a gap. **Fix:** put `slotStart: { $gt: now }` and `user` inside the atomic update filter; re-read on a miss to give the accurate error.
5. **Stale rain data in refunds.** `rainChanceAtBooking` can be days old for a late cancel. **Fix:** keep the fallback chain, record `rainSource` and cache age, cap stale-cache use at 6 hours, and fetch rain only when the slot is under 24 hours away.
6. **Rate limiter vs the concurrency demo.** A strict auth limit blocks a script that creates many users; behind Render's proxy all clients share one IP without `trust proxy`. **Fix:** the script logs in once and fires 20 parallel requests with one token; limiter off in tests; `app.set('trust proxy', 1)`.
7. **Demoing rain and failure on a live deploy** (real forecasts won't hit 60%). **Fix:** `WEATHER_MODE=mock` and a `WEATHER_BASE_URL` override, both env-only, plus a demo sequence that accounts for Render restarts.
8. **User input inside a regex** (`q` search). **Fix:** escape regex metacharacters.
9. **Geocoder realities** (403/429 for shared cloud IPs, ambiguous addresses). **Fix:** throttle, cache, `countrycodes=in`, optional fallback provider, show the resolved display name after saving.
10. **No pagination or ObjectId validation.** **Fix:** `limit`/`page` on lists; reject malformed ids with 400.

---

## 3. Conventions and constants

### Server environment variables
Validated with zod at boot; the app refuses to start on bad config.

- `NODE_ENV`, `PORT` (4000), `MONGODB_URI`
- `JWT_SECRET` (at least 32 chars), `JWT_EXPIRES_IN` (7d), `BCRYPT_ROUNDS` (10)
- `CLIENT_ORIGIN` (exact deployed frontend origin; comma-separated list allowed)
- `GEOCODER_USER_AGENT` (e.g. `TurfUp/1.0 (you@example.com)`), `GEOCODER_COUNTRY_CODES` (`in`), `GEOAPIFY_API_KEY` (optional fallback)
- `WEATHER_BASE_URL` (default Open-Meteo forecast URL), `WEATHER_MODE` (`live` | `mock`), `WEATHER_TIMEOUT_MS` (2500), `WEATHER_CACHE_TTL_MIN` (30), `WEATHER_STALE_MAX_HOURS` (6)
- `RAIN_THRESHOLD` (60), `HOLD_MINUTES` (5), `MAX_ADVANCE_DAYS` (30), `MAX_ACTIVE_HOLDS_PER_USER` (3), `DEFAULT_TIMEZONE` (`Asia/Kolkata`)
- Client: `VITE_API_URL`

### Time rules
- Store UTC `Date` values. `date` is a `YYYY-MM-DD` string in the **turf's** timezone.
- Build slot instants with Luxon: `DateTime.fromISO(date + 'T' + hh + ':00', { zone })`. Never `new Date('2026-12-20T06:00')` (parses in the server's zone).
- Compare only Dates or milliseconds. Compute "today" and "now hour" in the turf's zone.

### Money rules
- Integer paise in DB and API. Percent amounts: `Math.round(pricePaise * percent / 100)`. The client formats with `formatINR(paise)`.

### Error format and codes
Always `{ error: { code, message, details? } }`.

- 400: `VALIDATION_ERROR`, `INVALID_ID`, `DATE_OUT_OF_RANGE`
- 401: `UNAUTHENTICATED`, `INVALID_CREDENTIALS`, `TOKEN_EXPIRED`
- 403: `FORBIDDEN`
- 404: `NOT_FOUND`
- 409: `EMAIL_TAKEN`, `SLOT_TAKEN`, `SLOT_STARTED`, `NOT_CANCELLABLE`, `QUOTE_CHANGED`, `HOLD_EXPIRED`, `TURF_HAS_BOOKINGS`
- 422: `ADDRESS_NOT_FOUND`, `INVALID_SLOT` (with `details.reason`: `NOT_ON_HOUR`, `OUTSIDE_HOURS`, `IN_PAST`, `TOO_FAR_AHEAD`)
- 429: `RATE_LIMITED`, `TOO_MANY_HOLDS`
- 503: `GEOCODER_UNAVAILABLE`
- 500: `INTERNAL` (generic message; stack is logged, never returned)
- Weather problems are **never** an error response; they are a status field inside a 200.

---

## 4. Data model and indexes

### Collections

**User:** `_id`, `name`, `email` (unique, lowercased, trimmed), `passwordHash` (`select: false`), `createdAt`.

**Turf:** `_id`, `owner` (ref User), `name`, `sport` (enum: Football, Cricket, Badminton, Basketball, Tennis, Other), `address`, `geocodedAddress`, `location` (GeoJSON Point, `[lng, lat]`), `pricePerHourPaise`, `openTime`, `closeTime`, `timezone`, `isActive` (default true), `createdAt`, `updatedAt`.

**Booking:** `_id`, `turf`, `user`, `owner` (denormalized), `date`, `slotStart`, `slotEnd`, `pricePaise` (snapshot), `status` (`HELD | CONFIRMED | CANCELLED | EXPIRED`), `isActive`, `rainChanceAtBooking` (number or null), `refund` (`{ amountPaise, percent, reason, rainChanceUsed, rainSource, at }` or null), `holdExpiresAt`, `confirmedAt`, `cancelledAt`, `createdAt`.

### Indexes

- `User`: unique `{ email: 1 }`
- `Turf`: `{ location: '2dsphere' }`, `{ owner: 1 }`, `{ isActive: 1, sport: 1 }`
- `Booking`:
  - **`{ turf: 1, slotStart: 1 }` unique with `partialFilterExpression: { isActive: true }`** (the double-booking guard)
  - `{ user: 1, slotStart: -1 }` (my bookings)
  - `{ owner: 1, status: 1, slotStart: -1 }` (owner view)
  - `{ turf: 1, date: 1, isActive: 1 }` (slot listing)
  - `{ status: 1, holdExpiresAt: 1 }` (hold sweeper)

**Invariant:** `isActive` is true exactly when status is `HELD` or `CONFIRMED`. Every status change sets both fields in the same update.

---

## 5. API contract

"Optional auth" means the route works anonymously but adds personal fields (such as `HELD_BY_YOU`) when a valid token is sent.

**Auth**
- `POST /api/auth/signup` `{ name, email, password }` returns 201 `{ token, user }`; 409 `EMAIL_TAKEN`
- `POST /api/auth/login` returns `{ token, user }`; 401 `INVALID_CREDENTIALS`
- `GET /api/auth/me` (auth)

**Turfs**
- `GET /api/turfs` (public): `lat`, `lng`, `radiusKm`, `sport`, `q`, `page`, `limit`; returns `{ items, page, limit, total }`, with `distanceKm` when coordinates are sent
- `GET /api/turfs/:id` (public)
- `POST /api/turfs` (auth): 201; 422 `ADDRESS_NOT_FOUND`; 503 `GEOCODER_UNAVAILABLE`
- `PATCH /api/turfs/:id` (auth, owner): 403 for non-owners
- `DELETE /api/turfs/:id` (auth, owner): soft delete; 409 `TURF_HAS_BOOKINGS`
- `GET /api/turfs/:id/slots?date=YYYY-MM-DD` (optional auth)
- `GET /api/turfs/:id/weather?date=YYYY-MM-DD` (public, always 200)

**Bookings**
- `POST /api/bookings` (auth) `{ turfId, date, startTime }`: direct booking; 201, 409 `SLOT_TAKEN`, 422 `INVALID_SLOT`
- `POST /api/bookings/hold` (auth): same body; 201 with `holdExpiresAt` and `serverNow`; 429 `TOO_MANY_HOLDS`
- `POST /api/bookings/:id/confirm` (auth, booking owner): 409 `HOLD_EXPIRED`
- `POST /api/bookings/:id/release` (auth, booking owner)
- `GET /api/bookings/me` (auth), optional `status`
- `GET /api/bookings/:id/cancel-quote` (auth, booking owner)
- `POST /api/bookings/:id/cancel` (auth, booking owner), body `{ expectedAmountPaise? }`; 409 `QUOTE_CHANGED`, `SLOT_STARTED`, `NOT_CANCELLABLE`

**Owner**
- `GET /api/owner/turfs` (auth)
- `GET /api/owner/bookings?turfId=&status=&from=&to=&page=&limit=` (auth)
- `GET /api/owner/summary` (auth): per-turf and total gross, refunded, net

**Other**
- `GET /api/geocode?q=` (public, 10/min/IP): only for the near-me manual-location fallback
- `GET /health`: `{ status, db, uptime }`

**Rules for every route:** `userId` always comes from the JWT; ObjectIds are validated before use; request bodies are parsed with zod `.strict()` so unknown fields (`owner`, `status`, `pricePaise`) are rejected, not ignored. Another user's booking returns **404**; another user's turf edit returns **403**.

---

## 6. How simultaneous bookings are handled

**Scenario:** two (or twenty) users click "Book" on the same slot at the same instant.

**The mechanism is a database constraint, not application code.** `bookings` has a unique partial index on `{ turf, slotStart }` that applies only where `isActive` is `true`.

1. Every request validates its input (on the hour, inside opening hours, in the future, within 30 days), then calls `Booking.create(...)` directly. There is deliberately **no** "find the slot, see that it's free, then insert" step, because two requests can both pass that check before either inserts.
2. MongoDB checks each insert against the unique index. The index serializes competing inserts: exactly one gets in.
3. Every other insert fails with duplicate-key error code `11000`. The service catches it and returns **409 `SLOT_TAKEN`**.
4. The losing user's UI shows "Someone just booked this" and refetches the slot grid, where the slot now shows as booked. The Book button is also disabled while a request is pending, which stops accidental double-clicks from the same person.

**Why this holds up:**
- It works across **multiple server instances** and restarts, because the database is the referee. In-memory locks or flags would break the moment a second instance exists.
- No retries, locks or transactions are needed.
- Cancelled and expired bookings have `isActive: false`, so they fall out of the index and the slot becomes bookable again, while the database still guarantees at most one active booking per `(turf, slotStart)`.

**With the 5-minute hold (Phase 3):** the hold is the same insert with `status: 'HELD'` and `isActive: true`, so it occupies the slot and the loser of a race gets the same 409. Before inserting, the service flips any *expired* hold on that exact slot to `EXPIRED`/`isActive: false`. If two users both flip it and both insert, the unique index still lets only one through. `confirm` is a single atomic conditional update (`status: 'HELD'` and `holdExpiresAt > now` and the caller owns it), so an expired or released hold can't be confirmed.

**Proof you can show:** an integration test fires 20 parallel booking requests for one slot with `Promise.all` and asserts exactly one 201, nineteen 409s, and one active booking in the database. The same check is available as a script (`npm run concurrency`) against the live URL.

**One failure mode to prevent:** if the index doesn't exist yet when the first requests arrive (fresh database), the guarantee silently disappears. The server therefore awaits `Model.init()` for all models before listening and aborts startup if the partial unique index is missing; tests do the same.

---

## 7. PHASE 1: Foundation and core flows live (about 2 hours)

**Goal:** on the deployed URL a person can sign up, add a turf with a real address, see hourly slots, and book one, with double booking impossible. Covers requirements A, B and E.

### 1.0 Repo, scaffold, first deploy (about 20 min)

1. Create the GitHub repo (public). Add `.gitignore` (`node_modules`, `.env`, `dist`, `.DS_Store`), a stub `README.md`, and folders `server/` and `client/`.
2. **Server:** `npm init`, set `"type": "module"`. Install `express mongoose zod bcryptjs jsonwebtoken cors helmet express-rate-limit luxon morgan dotenv`. Dev: `nodemon vitest supertest mongodb-memory-server cross-env`. Scripts: `dev`, `start` (`node src/server.js`), `test`, `seed`.
3. Split `src/app.js` (builds and exports the Express app, no listening) from `src/server.js` (connects to the DB, then listens). Supertest needs this split.
4. Add `GET /health` returning `{ status: 'ok', db: mongoose.connection.readyState, uptime }`.
5. **Client:** `npm create vite@latest client -- --template react`; add `react-router-dom`. One page that calls `${VITE_API_URL}/health` and prints the result.
6. **Atlas:** create an M0 cluster and a database user, set Network Access to `0.0.0.0/0`, copy the connection string with `/turfup` as the database name.
7. **Render:** new Web Service, root directory `server`, build `npm install`, start `npm start`, health check path `/health`. Set env vars from Section 3 (start with `MONGODB_URI`, `JWT_SECRET`, `CLIENT_ORIGIN`, `NODE_ENV=production`).
8. **Vercel:** root directory `client`, env `VITE_API_URL` = the Render URL. Add `client/vercel.json` rewriting `/(.*)` to `/index.html` so deep links work.
9. Set `CLIENT_ORIGIN` on Render to the Vercel URL (no trailing slash) and redeploy.

**Done when:** the live frontend shows the live backend's `/health` JSON including `db: 1`.
Commit: `chore: scaffold server and client, hello-world deploy`. **Push #1.** Set a 45-minute phone timer for the hourly-push rule.

### 1.1 Backend infrastructure (about 15 min)

- `config/env.js`: zod schema over `process.env` with defaults from Section 3; throws a readable error on boot if invalid.
- `config/db.js`: connect, then `await Promise.all([User.init(), Turf.init(), Booking.init()])`, then read `Booking.collection.indexes()` and **abort startup if the partial unique index is missing**.
- `utils/HttpError.js`: `class HttpError extends Error { status, code, details }`.
- `middleware/errorHandler.js`: `HttpError` maps directly; `ZodError` to 400 `VALIDATION_ERROR` with field details; Mongoose `CastError` to 400 `INVALID_ID`; duplicate key `11000` on email to 409 `EMAIL_TAKEN`; JWT errors to 401; anything else to 500 `INTERNAL` with a generic message and a logged stack.
- `middleware/validate.js`: `validate({ body, query, params })` runs zod schemas and replaces `req.body` etc. with parsed values.
- Async error wrapper (or Express 5 native async) so rejected promises reach the error handler.
- `utils/objectId.js`: zod refinement using `mongoose.isValidObjectId`.
- `utils/time.js` (parse `HH:00` strings to integer hours, build slot instants, "today in zone"), `utils/money.js`.
- `app.js` order: `trust proxy`, helmet, cors (allowlist from `CLIENT_ORIGIN`), `express.json({ limit: '10kb' })`, morgan, routes, 404 handler, error handler. Set `mongoose.set('sanitizeFilter', true)`.

### 1.2 Auth (about 25 min), requirement E

- **Signup:** zod `{ name 1 to 60 chars, email valid, password 8 to 72 chars }` (72 is bcrypt's byte limit). Lowercase and trim the email, hash with `bcryptjs`, create the user, catch `11000` and return 409. Return `{ token, user }` with no hash.
- **Login:** find by lowercased email selecting `passwordHash`. If the user doesn't exist, still run `bcrypt.compare` against a constant dummy hash so timing doesn't reveal which emails exist. Always answer 401 `INVALID_CREDENTIALS` with one generic message.
- **JWT:** HS256, payload `{ sub: userId }`, expiry from env. Expired gives `TOKEN_EXPIRED`; anything else invalid gives `UNAUTHENTICATED`.
- **`requireAuth`:** read `Authorization: Bearer <token>`, verify, load `User.findById(sub)` (a deleted user's token stops working), attach `req.user = { id, name, email }`. **`optionalAuth`:** same, but continues anonymously.
- **Rate limit:** `/api/auth/*` at 20 requests per 15 minutes per IP, disabled when `NODE_ENV=test`.
- **Client:** `api/client.js` (base URL, JSON, Bearer header, normalizes errors to `{ status, code, message }`, clears the session on 401), `context/AuthContext.jsx` (token in `localStorage`, calls `/auth/me` on load), `ProtectedRoute`, Login and Signup pages showing server error messages.

**Done when:** duplicate email gives 409, wrong password 401, missing token 401, and the session survives a refresh.
Commit `feat(auth): signup, login, jwt middleware`. **Push #2.**

### 1.3 Turfs and geocoding (about 35 min), requirement A

**Geocoding service** `services/geocoding.js`, exposing `geocode(address)` returning `{ lat, lng, displayName }`:

- Request: `GET https://nominatim.openstreetmap.org/search?q=<address>&format=jsonv2&limit=1&countrycodes=in&addressdetails=1` with the `User-Agent` from env. Verify parameters in the current Nominatim docs while building.
- **Throttle:** a promise-chain queue guaranteeing at least 1.1 seconds between calls. **Cache:** Map keyed by normalized address (lowercase, collapsed spaces). **Timeout:** 5 seconds via `AbortController`.
- Empty result gives `HttpError(422, 'ADDRESS_NOT_FOUND')`. Timeout, 403, 429 or 5xx uses the fallback provider if `GEOAPIFY_API_KEY` is set (`https://api.geoapify.com/v1/geocode/search?text=...&limit=1&apiKey=...`, verified against its docs), otherwise `HttpError(503, 'GEOCODER_UNAVAILABLE')`.
- A turf is **never** saved without coordinates.

**Turf model and validation:**

- `name` 2 to 80, `sport` from the enum, `address` 5 to 200, `pricePerHourPaise` a positive integer up to 10,000,000, `openTime` matching `^([01]\d|2[0-3]):00$`, `closeTime` matching the same or exactly `24:00`, and `close > open` after parsing (overnight turfs are rejected with a clear message and listed as a limitation).
- Body schema is `.strict()`. `owner`, `location`, `timezone`, `geocodedAddress`, `isActive` are server-set only.

**Endpoints:**

- `POST /api/turfs`: validate, geocode, create with `owner: req.user.id` and `timezone: DEFAULT_TIMEZONE`, return 201 including `geocodedAddress` and coordinates.
- `GET /api/turfs`: pagination (`limit` default 20, max 50), optional `sport`, optional `q` using a **regex-escaped** case-insensitive match on name and address, only `isActive: true`. Newest first without coordinates (near-me is added in Phase 3).
- `GET /api/turfs/:id`: 404 for missing or inactive.
- `PATCH /api/turfs/:id`: load the turf; **if `turf.owner` differs from `req.user.id` return 403 before doing anything else** (no wasted geocoder calls); validate a partial schema requiring at least one field; re-geocode only if the address changed, and if geocoding fails reject the **whole** update with nothing changed.
- `GET /api/owner/turfs`: turfs where `owner` is the caller.

**Client:** `TurfList` cards, `TurfForm` for create and edit (rupees converted to paise). After saving it shows the geocoded display name and coordinates so a wrong match is obvious. `ADDRESS_NOT_FOUND` appears next to the address field. The Edit button shows only when `turf.owner === user.id`, but the server is the real gate.

**Done when:** a real Indian address geocodes plausibly, nonsense gives 422, user B gets 403 editing user A's turf.
Commit `feat(turfs): create, list, owner-only edit, server-side geocoding`. **Push #3.**

### 1.4 Slots and direct booking (about 35 min), requirement B

**Slot generation** `services/slots.js` (pure, unit-tested):

- `generateSlots({ openTime, closeTime, timezone, date })` returns `[{ startUtc, endUtc, hour }]`, one per hour from open to close (06:00 to 23:00 gives 17 slots; the last starts at 22:00).
- `buildSlotView({ slots, bookings, now, userId })` returns each slot with status `PAST` (start is not after now), `BOOKED`, `HELD` (unexpired hold by someone else), `HELD_BY_YOU` (own hold, with `holdExpiresAt`), or `FREE`. An expired hold counts as free in memory even if the DB row hasn't been cleaned yet. Other users' identities are never exposed.

**`GET /api/turfs/:id/slots?date=`:** validate `YYYY-MM-DD` and that it is a real date. More than `MAX_ADVANCE_DAYS` ahead gives 400 `DATE_OUT_OF_RANGE`. A date before today in the turf's zone is allowed and returns all `PAST`. Query `Booking.find({ turf, date, isActive: true })` and return `{ turf: { id, name, timezone, openTime, closeTime, pricePerHourPaise }, date, serverNow, slots: [{ start, end, hour, status, pricePaise, holdExpiresAt? }] }`.

**`POST /api/bookings` (direct booking)** via `services/bookingService.js`, one function `occupySlot({ userId, turf, date, startTime, status })` that Phase 3's hold reuses:

1. Validate `startTime` is on the hour, inside `[openTime, closeTime)`, in the future and within the advance window. Each failure gives 422 `INVALID_SLOT` with a specific `details.reason`. Build the set of valid slot starts from `generateSlots` and require membership.
2. Lazy-expire any stale hold on that exact slot (a no-op until Phase 3, but the call is already in place).
3. `Booking.create({ turf, user, owner: turf.owner, date, slotStart, slotEnd, pricePaise: turf.pricePerHourPaise, status, isActive: true, ... })`.
4. Catch error code `11000` and throw `HttpError(409, 'SLOT_TAKEN')`. **No `findOne` before `create`.** The database is the referee.

- `GET /api/bookings/me`: the caller's bookings, newest slot first, with turf name and address and a derived `canCancel` (confirmed and not started).

**Client:** `TurfDetail` with a date picker (min today, max +30 days), a `SlotGrid` colored by status, and a click on a free slot opening a confirm dialog with price and time. The button is disabled while the request is pending. On `409 SLOT_TAKEN` show "Someone just booked this" and refetch slots. A `MyBookings` page lists bookings.

**Done when:** the live app shows a slot as booked after booking, and two parallel `curl` booking requests for one slot give exactly one 201 and one 409.
Commit `feat(booking): slot generation and double-booking-safe booking`. **Push #4.**

### 1.5 Phase 1 exit

- Write a minimal `scripts/seed.js` (two users, three turfs with hard-coded coordinates, idempotent by email and turf name). It is extended in Phase 3.
- Smoke test the **live URL**: sign up, add a turf, book a slot, refresh, see it booked, then open a second browser as another user and see it booked there too.
- Update the README with local setup, live URLs and a data-model stub (README as you go, 5 minutes). Tag `phase-1`. **Push #5.**

---

## 8. PHASE 2: Weather, cancellation, refunds and tests (about 2 hours)

**Goal:** every piece of tricky logic exists and is provably correct. Covers requirements C and D, plus the stretch goal the evaluators weight most (tests on booking and refund logic). The refund function and its test table are written **before** the endpoints that use them.

### 2.1 Weather service (about 40 min), requirement C

**Upstream call** (verify parameters in the Open-Meteo docs while building):

```
GET {WEATHER_BASE_URL}?latitude=<lat>&longitude=<lng>
    &hourly=precipitation_probability&timezone=auto&forecast_days=16
```

With `timezone=auto`, `hourly.time` values are local ISO strings (e.g. `2026-12-20T18:00`) that match slot hours directly. `hourly.precipitation_probability` is a parallel array of integers that can contain `null`.

**`services/weather.js`:**

- Parse the response with a zod schema. Invalid JSON or the wrong shape counts as a failure. Build `Map<'YYYY-MM-DDTHH:00', number | null>`.
- **Timeout:** `AbortController` at `WEATHER_TIMEOUT_MS` (2500). Non-200, network error, abort and invalid shape are all one failure path.
- **Cache:** key `lat.toFixed(2) + ',' + lng.toFixed(2)`; entry `{ fetchedAt, hourly }`; fresh for `WEATHER_CACHE_TTL_MIN`. **Stale-if-error:** when a live call fails, serve a cached entry up to `WEATHER_STALE_MAX_HOURS` old and mark the result `stale`.
- **In-flight de-duplication:** `Map<key, Promise>` so ten simultaneous requests for one location cause one upstream call.
- **Failure back-off:** after 3 consecutive failures, skip live calls for 60 seconds and go straight to cache or "unavailable".
- **Mock mode:** `WEATHER_MODE=mock` returns deterministic data with no network call: hours 17 to 20 give 75, hours 6 to 9 give 10, all others 30. Used by tests and the demo; never reachable from a request.
- **API:** `getRainByHour({ lat, lng, timeoutMs? })` returns `{ status: 'ok' | 'stale' | 'unavailable', fetchedAt, hourly }` and **never throws**.
- Per-slot mapping: a past slot gives `status: 'past'` and null; a local-hour key missing from the map (beyond the 16-day window) gives `out_of_range`; present but `null` gives `unavailable`; otherwise `ok` with the number.

**Endpoint `GET /api/turfs/:id/weather?date=`:** returns `{ date, status, fetchedAt, threshold, slots: [{ start, rainChance, status, high }] }`, where `high` is `rainChance >= RAIN_THRESHOLD`. It **always answers 200**; an upstream failure is just `status: 'unavailable'` with null chances.

**Booking-time snapshot:** inside `occupySlot`, make one best-effort lookup with a shorter timeout (1500 ms) and store the number as `rainChanceAtBooking` (null on any failure). It never changes whether the booking succeeds.

**Client:**

- `SlotGrid` renders immediately; `useWeather(turfId, date)` runs in parallel and `RainBadge` fills in afterwards. Badge states: a percentage (highlighted at 60 or more), "Weather unavailable", "Forecast not available yet" (out of range), or nothing for past slots.
- **Warning dialog:** when the chosen slot's `rainChance >= 60`, the confirm dialog shows a visible rain warning (percentage plus the refund rule in one line) and a "Book anyway" action. If the chance is unknown, it says "Forecast unavailable, you can still book" and proceeds normally.

**Done when:** pointing `WEATHER_BASE_URL` at a dead URL still lets you book, slots load instantly, and the badge says "Weather unavailable".
Commit `feat(weather): resilient open-meteo service with cache, timeout, fail-open`. **Push #6.**

### 2.2 Refund function and its test table first (about 20 min), requirement D

`services/refund.js` has **no imports of models, network or the real clock**:

```
calculateRefund({ pricePaise, slotStart, now, rainChance, rainThreshold = 60 })
  msUntil = slotStart - now
  if msUntil <= 0                                        -> { allowed: false, reason: 'SLOT_STARTED' }
  if msUntil >= 24h                                      -> 100, 'EARLY_CANCEL'
  if rainChance != null && rainChance >= rainThreshold   -> 100, 'RAIN_CHECK'
  else                                                   -> 50,  'LATE_CANCEL'
  amountPaise = Math.round(pricePaise * percent / 100)
  return { allowed: true, percent, amountPaise, reason, rainChanceUsed: rainChance }
```

A sibling `describeRefund(result, rainSource)` builds the human sentence, e.g. "100% refund. Rain check: 72% chance of rain." or "50% refund. Rain data was unavailable, so the standard late-cancellation rule was applied."

Write `tests/refund.test.js` **first** as an `it.each` table (rows in 2.5), watch it fail, then implement.

### 2.3 Cancel quote and cancel endpoints (about 35 min)

**Rain resolution for cancels** `resolveRainForCancel(booking, turf, now)`:

- If the slot is **24 hours or more away**, don't fetch weather at all; return `{ rainChance: null, source: 'not_needed' }`.
- Otherwise try in order: live or fresh-cached lookup with a 1500 ms timeout (`live`), stale cache up to 6 hours (`cache`, with its age), the booking's `rainChanceAtBooking` (`booking_snapshot`), then `null` (`unknown`).

**`GET /api/bookings/:id/cancel-quote`:**

1. Query `{ _id, user: req.user.id }`. Missing or someone else's gives **404** (existence isn't leaked).
2. Status other than `CONFIRMED` gives 409 `NOT_CANCELLABLE` (with `details.reason` such as `ALREADY_CANCELLED` or `NOT_CONFIRMED`). Slot started gives 409 `SLOT_STARTED`.
3. Resolve rain, run `calculateRefund` with the booking's **stored** `pricePaise` (a later price edit can't change it), and return `{ percent, amountPaise, reason, message, rainChanceUsed, rainSource, quotedAt }`.

**`POST /api/bookings/:id/cancel`:**

1. Repeat the checks and recompute the refund **on the server**. Nothing the client sends decides the amount.
2. If the body has `expectedAmountPaise` and it differs from the recomputed amount (forecast moved, or the 24-hour line was crossed while the dialog was open), return 409 `QUOTE_CHANGED` with the fresh quote. The client shows the new amount and asks again.
3. **Atomic update** with every guard in the filter:

```js
Booking.findOneAndUpdate(
  { _id, user: req.user.id, status: 'CONFIRMED', slotStart: { $gt: now } },
  { $set: { status: 'CANCELLED', isActive: false, cancelledAt: now,
            refund: { amountPaise, percent, reason, rainChanceUsed, rainSource, at: now } } },
  { new: true }
)
```

4. If it returns null, re-read the booking and answer precisely: already cancelled gives 409 `NOT_CANCELLABLE`; slot started in the meantime gives 409 `SLOT_STARTED`; missing gives 404. Two simultaneous cancels produce one success and one 409, never a double refund.
5. Success returns the booking including the stored refund breakdown.

**Client:** on `MyBookings`, Cancel fetches the quote and shows a modal with the amount, percent, reason sentence and rain figure used; Confirm posts with `expectedAmountPaise`. A `QUOTE_CHANGED` response swaps in the new quote. Started slots show "Slot started" with no button. Cancelled bookings display their refund breakdown. The slot grid shows a cancelled slot as FREE again.

**Done when:** all four rows of the refund table can be reproduced through the UI (mock weather for the rain row) and cancelling twice fails the second time.
Commit `feat(cancel): quote, atomic cancel, rain-check refunds`. **Push #7.**

### 2.4 Test harness (about 15 min)

- Vitest config with `setupFiles`: start one `mongodb-memory-server` for the run, connect, and **call `init()` on every model so the partial unique index exists** before any test. Between tests clear collections with `deleteMany`, **not** `dropDatabase` (which would drop the indexes).
- Test env: `NODE_ENV=test`, `WEATHER_MODE=mock`, rate limits off, `JWT_SECRET` set.
- Helpers: `createUser()` returning `{ user, token }`, `createTurf(owner, overrides)` inserting directly through the model (skipping the geocoder), `bookSlot(...)`.
- Time: pure functions take `now` as an argument. For HTTP-level tests needing another clock use `vi.useFakeTimers({ toFake: ['Date'] })` with `vi.setSystemTime(...)`, faking **only** `Date` so database and HTTP timers keep working.
- Third-party calls: stub global `fetch` with `vi.stubGlobal` for the geocoder and weather (success, 500, invalid JSON, a never-resolving promise that honours abort).

### 2.5 The test suite (about 45 min)

**`refund.test.js` (table-driven, pure)**
- 48h before gives 100 (`EARLY_CANCEL`); exactly 24h00m gives 100; 23h59m with rain 20 gives 50 (`LATE_CANCEL`)
- Under 24h with rain 59 gives 50; rain exactly 60 gives 100 (`RAIN_CHECK`); rain 90 gives 100
- 24h or more with rain 95 still gives 100 with reason `EARLY_CANCEL`
- `now` equal to `slotStart`, and `now` after it, give `allowed: false`
- Under 24h with `rainChance: null` gives 50
- Odd price (99,999 paise) rounds to an integer: 50 percent gives 50,000

**`slots.test.js`**
- 06:00 to 23:00 gives 17 slots, first at 06:00 local, last at 22:00 local, UTC instants correct for `Asia/Kolkata`
- Close at `24:00` gives a last slot at 23:00
- Today's elapsed hours are `PAST`; a past date is all `PAST`
- A booked slot shows `BOOKED`; after cancellation it shows `FREE`
- An expired hold counts as `FREE`

**`booking.concurrency.test.js`**
- 20 parallel `POST /api/bookings` for one slot with `Promise.all`: exactly one 201, nineteen 409 `SLOT_TAKEN`, exactly one active booking in the database
- The same race with 20 **different** users
- Cancel then rebook the same slot succeeds
- Parallel bookings of **different** slots all succeed
- Invalid slots (not on the hour, outside hours, in the past, beyond 30 days) each give 422 with the right `details.reason`

**`cancel.test.js`**
- Each refund bucket end to end through HTTP, with the stored `refund` object checked
- Cancel twice gives 409; two parallel cancels give one 200 and one 409
- Slot started gives 409 `SLOT_STARTED`
- Turf price changed after booking: refund still uses the booking's own price
- `expectedAmountPaise` mismatch gives 409 `QUOTE_CHANGED`
- Another user's cancel and quote both give 404

**`weather.test.js`**
- Timeout, 500, invalid JSON and a `null` probability give `unavailable` or null, never an exception
- Stale cache served on failure; a too-old stale cache is not served
- In-flight de-duplication makes exactly one upstream call for parallel requests
- Date beyond the window gives `out_of_range`
- **Booking still succeeds with the weather service failing** (the fail-open proof)
- The weather endpoint answers 200 even when upstream is down

**`auth.test.js` and `ownership.test.js`**
- Duplicate email gives 409 (case-insensitively); wrong password 401; missing, malformed and expired tokens 401
- User B editing user A's turf gives 403; body fields `owner`, `pricePaise`, `status` are rejected

**Targets:** 100 percent branch coverage on `refund.js`; high coverage on `bookingService` and `weather`. Add `npm run test:coverage`.

### 2.6 Live concurrency script (about 10 min)

`server/scripts/concurrency.js`, run as `npm run concurrency -- <apiBase> <email> <password> <turfId> <date> <startTime> [N=20]`:

- Logs in **once**, then fires N parallel booking requests with that one token (the unique index doesn't care who asks, and this avoids the auth rate limit).
- Prints a count of each status code and response times, and exits non-zero unless exactly one 201 occurred.
- Works against localhost and the live Render URL.

### 2.7 Phase 2 exit

- All tests green locally. Run the concurrency script against the live URL once.
- Extend the README with the refund table, the boundary decisions (exactly 24h is 100 percent, exactly 60 percent is a rain check, "started" means `now >= slotStart`) and the weather fallback chain. Tag `phase-2`. **Push #8** (and Push #9 when tests land, if not already pushed).

---

## 9. PHASE 3: Stretch goals, hardening, docs and demo readiness (about 1.5 hours plus a 30-minute freeze)

**Goal:** finish the remaining stretch goals in priority order (tests are already done in Phase 2), harden the app, and make the submission explainable. Anything cut should be the least valuable thing.

### 3.1 Owner view (about 20 min)

**`GET /api/owner/summary`:** one aggregation on `bookings`:

```js
[ { $match: { owner: ObjectId(req.user.id), status: { $in: ['CONFIRMED', 'CANCELLED'] } } },
  { $group: {
      _id: '$turf',
      confirmedCount: { $sum: { $cond: [{ $eq: ['$status', 'CONFIRMED'] }, 1, 0] } },
      cancelledCount: { $sum: { $cond: [{ $eq: ['$status', 'CANCELLED'] }, 1, 0] } },
      grossPaise:    { $sum: '$pricePaise' },
      refundedPaise: { $sum: { $ifNull: ['$refund.amountPaise', 0] } } } },
  { $addFields: { netPaise: { $subtract: ['$grossPaise', '$refundedPaise'] } } } ]
```

Then fetch turf names with one `Turf.find({ _id: { $in: ids } })` and return per-turf rows plus totals. State these definitions in the README: **gross** is the price of every booking that was ever confirmed, **refunded** is what was handed back, **net** is gross minus refunded. A fully rain-checked cancellation contributes zero net, a late cancellation half, a kept booking its full price. `HELD` and `EXPIRED` are never counted. An owner with no bookings gets empty rows and zero totals.

**`GET /api/owner/bookings`:** filters `turfId` (must belong to the caller, otherwise 403 or an empty list), `status`, `from` and `to` on `date`, with pagination, sorted by `slotStart` descending, including the player's name. Always scoped by `owner: req.user.id`.

**Client:** `OwnerDashboard` with summary cards (total net, gross, refunded), a per-turf table, and a bookings table with turf and status filters. `MyTurfs` lists the owner's turfs with Edit links.

**Tests:** a three-booking scenario (one kept, one early cancel, one late cancel) gives the exact gross, refunded and net; another owner's data never appears.

Commit `feat(owner): bookings and revenue aggregation`. **Push #10.**

### 3.2 Turfs near me (about 20 min)

**Backend:** extend `GET /api/turfs` when `lat` and `lng` are present. Validate latitude -90 to 90, longitude -180 to 180, `radiusKm` 1 to 100 (default 25). Pipeline:

```js
[ { $geoNear: { near: { type: 'Point', coordinates: [lng, lat] },
                distanceField: 'distanceMeters', spherical: true,
                maxDistance: radiusKm * 1000,
                query: { isActive: true, ...(sport && { sport }) } } },
  { $facet: { items: [{ $skip }, { $limit }], total: [{ $count: 'n' }] } } ]
```

`$geoNear` must be the first stage and needs the `2dsphere` index (only one exists on `turfs`, so no `key` option is needed). Map `distanceMeters` to `distanceKm` rounded to one decimal. Watch the coordinate order: GeoJSON is **`[lng, lat]`**, the classic swapped-axes bug.

**`GET /api/geocode?q=`:** public, limited to 10 requests per minute per IP, using the same throttled and cached geocoder. Returns `{ lat, lng, displayName }`.

**Client:** `useGeolocation` hook calling `navigator.geolocation.getCurrentPosition` with an 8-second timeout and states `idle | loading | granted | denied | error`. A "Near me" button runs it. When denied or unavailable, show a text box ("Enter your area") that calls `/api/geocode` and then runs the same near-me query. Cards show distance, sorted nearest first. Geolocation needs HTTPS, which Vercel and localhost both provide.

**Tests:** three turfs at known coordinates come back in distance order; the radius filter excludes the far one; out-of-range lat/lng is rejected; the sport filter is respected.

Commit `feat(turfs): near-me search with geoNear and location fallback`. **Push #11.**

### 3.3 Slot hold (about 35 min)

The schema, the lazy-expire call site and the shared `occupySlot` function already exist from Phase 1, so this step adds endpoints, a sweeper and the UI flow.

**Lazy expiry helper** `expireStaleHolds(filter)`: `updateMany({ ...filter, status: 'HELD', holdExpiresAt: { $lt: now } }, { $set: { status: 'EXPIRED', isActive: false }, $unset: { holdExpiresAt: 1 } })`. Called (a) inside `occupySlot` for the exact slot before inserting, (b) by the slot listing for that turf and date, (c) when counting a user's holds. Correctness **never** depends on it succeeding: reads also treat an expired hold as free in memory, and the unique index remains the final arbiter. Do not use a Mongo TTL index (it lags about 60 seconds and would delete rows).

**Endpoints:**

- `POST /api/bookings/hold`: count the user's active, unexpired holds; at `MAX_ACTIVE_HOLDS_PER_USER` return 429 `TOO_MANY_HOLDS`. Then `occupySlot({ status: 'HELD', holdExpiresAt: now + HOLD_MINUTES })`. Returns 201 with the booking, `holdExpiresAt`, `serverNow` and the rain snapshot.
- `POST /api/bookings/:id/confirm`: atomic `findOneAndUpdate({ _id, user, status: 'HELD', holdExpiresAt: { $gt: now } }, { $set: { status: 'CONFIRMED', confirmedAt: now }, $unset: { holdExpiresAt: 1 } })`. A null result gives 409 `HOLD_EXPIRED` (or 404 if it isn't the caller's). Confirming twice is rejected cleanly.
- `POST /api/bookings/:id/release`: the same pattern, setting `EXPIRED` and `isActive: false`, only for the caller's own `HELD` booking.
- **Sweeper** `jobs/holdSweeper.js`: `setInterval` every 60 seconds running `expireStaleHolds({})`, with `.unref()`, not started in tests, errors caught and logged. Housekeeping only, which matters because a sleeping Render instance doesn't run it.
- `GET /api/bookings/me` shows a `HELD` booking with its expiry and hides `EXPIRED` unless `status=EXPIRED` is requested.
- `POST /api/bookings` (direct) stays for scripts, tests and API users.

**Client flow:** clicking a free slot calls `hold`. A modal opens with the price, the rain warning (if high) and a countdown. The countdown uses `holdExpiresAt` and corrects for clock skew with `serverNow` (offset = serverNow minus the client's time at response). "Confirm booking" calls `confirm`; "Cancel" calls `release`. At zero the modal closes with "Your hold expired" and the grid refreshes. If the user just closes the tab the hold expires on its own. `HELD_BY_YOU` slots show a countdown and a resume action; slots held by others show as unavailable.

**Tests:**
- A hold blocks other users (409) and appears as `HELD` in slots
- 20 parallel holds on one slot give exactly one 201
- After `holdExpiresAt` passes (set it into the past in the DB or advance fake time), another user can hold the slot and the original holder's confirm gives 409 `HOLD_EXPIRED`; the stale row was flipped to `EXPIRED` with `isActive: false`
- Confirm after release fails; confirming someone else's hold gives 404; double confirm fails
- A fourth simultaneous hold by one user gives 429
- A confirmed hold can be cancelled through the normal refund path

Commit `feat(booking): 5-minute slot hold with lazy expiry`. **Push #12.**

### 3.4 Turf edit and delete guards (about 10 min)

- **Changing hours:** reject with 409 `TURF_HAS_BOOKINGS` (listing the conflicting dates) if any future active booking would fall outside the new `openTime` to `closeTime`.
- **Changing price:** allowed; only future bookings use it; old bookings keep their `pricePaise`.
- **`DELETE /api/turfs/:id`:** owner only; soft delete (`isActive: false`); refuse with 409 while future active bookings exist. Deleted turfs vanish from lists and return 404 on detail; past bookings keep their references.
- Tests for each guard.

### 3.5 Hardening (about 15 min)

- `helmet()`, CORS allowlist from `CLIENT_ORIGIN` (also `http://localhost:5173` outside production), body limit `10kb`.
- `app.set('trust proxy', 1)` so rate limits see real client IPs behind Render.
- Rate limits: auth 20 per 15 minutes, geocode 10 per minute, general API 300 per 15 minutes. All disabled when `NODE_ENV=test`.
- Refuse to boot if `JWT_SECRET` is under 32 characters. Production errors never include stack traces.
- `mongoose.set('sanitizeFilter', true)` plus `.strict()` zod bodies against operator injection; regex-escape the `q` search.
- Graceful shutdown on `SIGTERM` (close the HTTP server, then the Mongo connection). Log unhandled rejections.
- `.env.example` for both apps with every variable from Section 3; confirm no secret ever entered git history (search history for `mongodb+srv` and `JWT_SECRET`).
- Quick `npm audit` look; act only on something critical.

### 3.6 Frontend resilience (about 10 min, essentials only)

- Loading, empty and error states on every page; buttons disabled while a request is pending; a visible message for every API error code.
- **Cold-start handling:** ping `/health` on app load; if the first request takes more than 4 seconds show "Waking up the server, this can take up to a minute". Retry network failures on the first request with short back-off.
- The slot grid refetches every 30 seconds and after any `SLOT_TAKEN` or `HOLD_EXPIRED` response, so stale screens heal themselves.

### 3.7 Seed script, README and repo hygiene (about 20 min, partly done as you go)

- **`npm run seed`** (idempotent): `owner@demo.com`, `player@demo.com` and `player2@demo.com` with a documented demo password; three turfs at fixed coordinates in different sports and prices; bookings relative to now: one more than 24 hours away, one inside 24 hours (to demo the 50 percent and rain-check paths), one already started (to demo "not cancellable"), one cancelled with a refund, and one expired hold.
- **README** (finish what earlier phases started): live URLs at the top; features; stack and why each third-party API was chosen with its limits and failure handling; local setup and `.env.example`; data model with the partial unique index explained; API list; an **edge cases handled** table; **decisions and trade-offs** (why a partial unique index, why fail-open weather, why UTC storage, why paise, why direct and hold flows share one function, why a UI-only rain warning); how to run tests and the concurrency script; **known limitations and what I'd do next**.
- **Limitations to write down:** no real payments or idempotency keys; JWT in `localStorage`; no refresh tokens or email verification; whole-hour slots and one timezone per turf; no overnight turfs; in-memory weather and geocode caches (Redis in production); Nominatim and Open-Meteo free-tier limits; polling instead of websockets; Atlas open to all IPs; no booking notifications.
- **Git hygiene:** small commits with clear messages (`feat(...)`, `fix(...)`, `test(...)`, `docs(...)`, `chore(...)`), pushes at least hourly, tags `phase-1`, `phase-2`, `phase-3`. Tag `phase-3` and **Push #13**.

### 3.8 Freeze and rehearsal (last 30 minutes)

1. **Freeze features.** Only bug fixes from here.
2. Redeploy both services from `main`. Check every env var on Render and Vercel against `.env.example`. Confirm `CLIENT_ORIGIN` exactly matches the Vercel URL.
3. Run `npm test` one last time, then the concurrency script against the live URL.
4. Run the **live smoke checklist** (Section 10.1) as two real users in two browsers.
5. Reseed if the demo data has drifted (relative times go stale).
6. Rehearse the demo (Section 10.2) once, out loud, with a timer.
7. Five minutes before the session ends: ping `/health` so Render is awake; open all tabs you need.
8. Final push. Verify on GitHub that the last commit, the README and the live links are correct.

---

## 10. Demo, smoke test and walkthrough

### 10.1 Live smoke checklist
- Signup, logout, login as two users
- Owner adds a turf with a real address; the geocoded name looks right
- Player sees the turf in the list and in "near me"
- Slots show FREE, BOOKED and PAST correctly for today
- Rain badges load; a slow or failing weather call doesn't delay the grid
- Hold, countdown, confirm; the second user sees the slot as unavailable immediately
- Cancel in each refund bucket; the quote matches the stored refund
- Owner dashboard totals match the cancellations just made
- A non-owner edit attempt shows 403 in the network tab

### 10.2 Demo script (5 to 8 minutes, in this order)
1. Two users signed up; the owner edits the turf, the player is refused with 403.
2. Add a turf with a real address and show the geocoded coordinates (server-side only).
3. Open slots: free, booked and past, with rain badges.
4. Hold a slot with high rain chance (mock weather): show the countdown and the warning, then confirm.
5. **Run the concurrency script live:** 20 parallel requests, exactly one winner.
6. Cancel in all three refund buckets and show a started slot being blocked; point at the explained refund sentence.
7. **Weather failure:** show the "weather unavailable" state while booking still works.
8. Owner dashboard: gross, refunded, net, and the definition.
9. Code walkthrough: `Booking` model and index, then `occupySlot`, then `refund.js` and its test table, then `weather.js`, then the ownership-scoped queries.
10. Close with limitations and next steps.

**Render restart caveat for steps 4 and 7:** changing `WEATHER_MODE` or `WEATHER_BASE_URL` restarts the service (about a minute plus cold start). Either (a) prepare the mock-mode state before the demo starts and do the failure demonstration last, or (b) run a second local server with a different env for the failure demo. Decide this during rehearsal, not live.

### 10.3 Phrases worth rehearsing
- "The database is the referee, not my code."
- "Weather is advisory, so it can never block a booking."
- "Refund is a pure function, so every rule is a row in a test table."
- "The server recomputes the refund, so the client can't choose its own amount."
- "Expired holds are handled lazily, so correctness doesn't depend on a background job."

---

## 11. If you fall behind: the cut list

Protect, in this order: (1) the deployed end-to-end core flow, (2) double-booking safety and its concurrency test, (3) refund logic and its table tests, (4) weather fail-open, (5) ownership checks, (6) README and demo.

Cut in this order, first item first:

1. Visual polish and messages beyond the basics
2. Fallback geocoder provider and the `/api/geocode` manual-location box
3. Owner bookings filters (keep the summary)
4. Hold sweeper job (lazy expiry already covers correctness)
5. Turf delete and edit-guard extras
6. `QUOTE_CHANGED` handling (the server still recomputes)
7. The hold UI (direct booking from Phase 1 keeps working)

---

## 12. Definition of done

**Core flows work end to end**
- Signup, add turf, view slots, hold, confirm, cancel all work on the deployed URL as two different users
- Near me, owner view and hold all work live

**Tricky logic is correct**
- Concurrency test and live script show exactly one winner
- Refund table tests are green with every boundary
- Ownership tests are green (turf edit, booking cancel, owner data)

**Third-party APIs**
- Timeout, cache, stale fallback, back-off and the "unavailable" state are demonstrated
- Geocoder is throttled and cached with a User-Agent set; the 422 and 503 paths are shown

**Code structure and data model**
- Layers respected, indexes verified at startup, README explains the model

**How you talk about your work**
- README complete, demo rehearsed, limitations written honestly

**Process rules**
- Pushed at least hourly with a clean history, live URL working, `.env.example` present, no secrets committed
