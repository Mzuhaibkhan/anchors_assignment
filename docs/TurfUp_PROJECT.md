# TurfUp — Turf Booking & Rain-Check Platform

> Players discover sports turfs, see free hourly slots, check the chance of rain per slot, book, and get a fair refund if rain spoils the game.
> **The evaluators care about logic, edge cases, and how you explain your work, not visual polish.**

---

## 1. What is being evaluated (build around this)

| Criterion | What it means for you |
|---|---|
| Core flows work end to end | Signup → add turf → view slots → book → cancel, all on the **deployed** app |
| Tricky logic is correct | Double booking, refund rules, ownership checks |
| Third-party API handling | Read the docs, handle rate limits, timeouts, failures |
| Code structure & data model | Clean layers, sensible schema, correct indexes |
| How you talk about your work | README, live demo, code walkthrough |

**Hard rules from the brief**
- Push to GitHub **at least once every hour** during the session.
- **Live hosted URL is mandatory** (frontend + backend). Local-only is not reviewed.
- README must have: local setup, live URL, data model explanation, known limitations / what you'd do with more time.
- Live demo + code walkthrough at the end.

---

## 2. Stack

| Layer | Choice |
|---|---|
| Frontend | React (Vite) + React Router, plain fetch/axios |
| Backend | Node.js + Express |
| DB | MongoDB Atlas (free tier) + Mongoose |
| Geocoding | Nominatim (OpenStreetMap), free, no key. Needs a `User-Agent` header, max 1 req/sec. Fallback option: Geoapify / LocationIQ (free key) if Indian addresses resolve poorly |
| Weather | Open-Meteo, free, no key, hourly `precipitation_probability`, ~16-day forecast |
| Auth | bcrypt + JWT |
| Validation | zod (or joi) |
| Time handling | luxon (timezone-safe) |
| Tests | Vitest/Jest + supertest (+ mongodb-memory-server) |
| Hosting | Vercel/Netlify (FE), Render/Railway (BE), Atlas (DB) |

> Verify exact API params in the official docs while building. The brief explicitly says reading the docs is part of the test.

---

## 3. Essential scope (must be done first)

### A. Turf listings
- Create turf: `name, sport, address, pricePerHour, openTime, closeTime`.
- **Server-side** geocoding: address → `lat/lng`. Never call geocoder from the browser.
- Store in MongoDB (GeoJSON point so "near me" is easy later).
- **Only the owner can edit** (check `turf.owner === req.user.id` on the server → else `403`).

### B. Slots & booking
- `GET slots` for a turf + date: all hourly slots between open and close, each `FREE` / `BOOKED` (and `PAST` for hours already gone).
- Logged-in users can book a free slot.
- **No double booking, even on simultaneous clicks** → enforced by a **unique index in MongoDB**, not by "check then insert" in code.

### C. Weather on slots
- Show rain chance per slot hour.
- Rain chance ≥ 60% → warn before the user confirms the booking.
- Weather API slow/down → **booking must still work** (timeout + fail-open).

### D. Cancellation & rain-check refunds
| Situation | Refund |
|---|---|
| Cancelled ≥ 24h before slot | 100% |
| Cancelled < 24h before, rain chance < 60% | 50% |
| Cancelled < 24h before, rain chance ≥ 60% | **100% (rain check)** |
| Slot already started | **Not cancellable** |

- Show refund amount **before** the user confirms. No real payments; it is just state + a number.
- Only the user who made the booking can cancel it.

### E. Auth (minimal)
- Email + password signup/login. Hash with bcrypt. JWT on protected routes.

---

## 4. Data model

```js
// User
{ _id, name, email (unique, lowercase), passwordHash, createdAt }

// Turf
{
  _id, owner: ObjectId(User), name, sport, address,
  location: { type: "Point", coordinates: [lng, lat] },   // 2dsphere index
  pricePerHour: Number,
  openTime: "06:00", closeTime: "23:00",                  // local to the turf
  timezone: "Asia/Kolkata",
  createdAt
}

// Booking
{
  _id, turf: ObjectId(Turf), user: ObjectId(User),
  date: "2026-12-20",                // local date, for easy querying
  slotStart: Date (UTC), slotEnd: Date (UTC),
  price: Number,                     // snapshot of price at booking time
  status: "HELD" | "CONFIRMED" | "CANCELLED" | "EXPIRED",
  isActive: Boolean,                 // true while it occupies the slot
  rainChanceAtBooking: Number | null,
  refund: { amount, percent, reason, rainChanceUsed, at } | null,
  holdExpiresAt: Date | null,        // only for slot-hold stretch goal
  createdAt, cancelledAt
}

// THE double-booking guard:
BookingSchema.index(
  { turf: 1, slotStart: 1 },
  { unique: true, partialFilterExpression: { isActive: true } }
);
```

**Why a partial unique index?** Only *active* bookings block a slot. When a booking is cancelled (`isActive: false`) the slot becomes bookable again, while the DB still guarantees only one active booking per `(turf, slotStart)`.

---

## 5. API design

| Method | Route | Auth | Notes |
|---|---|---|---|
| POST | `/api/auth/signup` | – | validate, hash, return JWT |
| POST | `/api/auth/login` | – | |
| GET | `/api/turfs` | – | list (+ `?lat&lng` for near-me stretch) |
| GET | `/api/turfs/:id` | – | |
| POST | `/api/turfs` | ✔ | geocode server-side; `422` if address not found |
| PATCH | `/api/turfs/:id` | ✔ owner | `403` otherwise; re-geocode if address changed |
| GET | `/api/turfs/:id/slots?date=YYYY-MM-DD` | – | slots + status + rain chance |
| POST | `/api/bookings` | ✔ | `{turfId, date, startTime}` → `201` or `409 SLOT_TAKEN` |
| GET | `/api/bookings/me` | ✔ | my bookings |
| GET | `/api/bookings/:id/cancel-quote` | ✔ owner of booking | returns refund preview |
| POST | `/api/bookings/:id/cancel` | ✔ owner of booking | recomputes refund **server-side** |
| GET | `/api/owner/bookings` | ✔ | stretch: bookings + revenue for my turfs |

Always derive `userId` from the JWT, **never** from the request body.

---

## 6. Core logic

### 6.1 Booking (no double booking)
```js
try {
  booking = await Booking.create({ turf, user, slotStart, slotEnd, price,
                                   status: "CONFIRMED", isActive: true, ... });
} catch (err) {
  if (err.code === 11000) throw new HttpError(409, "SLOT_TAKEN");
  throw err;
}
```
No `findOne` → `create` race. The database is the referee.

Validate before inserting:
- slot start is on the hour and inside `[openTime, closeTime)`
- slot is in the future
- date is not absurdly far ahead (e.g. max 30 days)

### 6.2 Refund (pure function, easy to test)
```js
function calculateRefund({ price, slotStart, now, rainChance, rainThreshold = 60 }) {
  const msUntil = slotStart - now;
  if (msUntil <= 0) return { allowed: false, reason: "SLOT_STARTED" };

  if (msUntil >= 24 * 3600 * 1000)
    return { allowed: true, percent: 100, amount: price, reason: "EARLY_CANCEL" };

  if (rainChance != null && rainChance >= rainThreshold)
    return { allowed: true, percent: 100, amount: price, reason: "RAIN_CHECK" };

  return { allowed: true, percent: 50, amount: price * 0.5, reason: "LATE_CANCEL" };
}
```
- Inject `now` so tests don't depend on the real clock.
- Boundary decisions (write them in README): exactly 24h → 100% ("24+"); `now >= slotStart` → "started"; rain exactly 60% → rain-check applies.

### 6.3 Weather service (resilient)
- **One call per turf + date** (Open-Meteo returns all 24 hours) → don't call per slot.
- Request with `timezone=auto` so hourly timestamps are in the turf's local time and match slots.
- **Timeout ~2–3 s** (AbortController). On timeout/error/non-200 → `rainChance: null`, `weatherStatus: "unavailable"`.
- **In-memory cache** keyed by `(lat rounded to 2dp, lng rounded to 2dp, date)` with 15–30 min TTL. If the API fails, serve the stale cached value if available.
- Date beyond forecast range or in the past → `null` with a clear status (`"out_of_range"`), still bookable.
- UI shows "Weather unavailable" instead of blocking anything.

### 6.4 Geocoding service
- Nominatim: send a real `User-Agent`, respect 1 req/s (a tiny queue/throttle is enough).
- Handle: no results → `422 ADDRESS_NOT_FOUND`; network/429 → `503` with a friendly message; don't create the turf with bad coordinates.
- Keep it behind an interface (`geocode(address)`) so swapping provider is trivial.

### 6.5 Cancel flow
1. Load booking, check `booking.user === req.user.id`.
2. Check status is `CONFIRMED` and slot not started.
3. Get rain chance (fresh fetch with timeout → else cache → else `rainChanceAtBooking` → else `null`).
4. `calculateRefund(...)`.
5. Update atomically: `findOneAndUpdate({ _id, status: "CONFIRMED" }, { status: "CANCELLED", isActive: false, refund, cancelledAt })`. Cancelling twice can't double-refund.
6. Return refund breakdown, including the **reason** ("100% refund, rain chance 72%").

> Decision to defend in the demo: if the weather is unknown at cancel time and there is no cached value, apply the standard rule and say so in the refund reason.

---

## 7. Edge cases checklist

**Booking / slots**
- [ ] Two simultaneous bookings → exactly one `201`, the rest `409`
- [ ] Booking a past slot / slot already started
- [ ] Slot outside opening hours or not on the hour
- [ ] Closing time ≤ opening time (validate on turf create; decide on overnight support)
- [ ] Past hours of *today* shown as `PAST`, not `FREE`
- [ ] Cancelled slot becomes bookable again

**Auth / ownership**
- [ ] Editing someone else's turf → `403`
- [ ] Cancelling someone else's booking → `403/404`
- [ ] Duplicate email on signup → `409`; email normalised to lowercase
- [ ] Missing/expired JWT → `401`

**Weather**
- [ ] API timeout / 5xx / invalid JSON → booking still works
- [ ] Date past forecast window → no crash
- [ ] Warning only when `rainChance >= 60`, and shown before final confirm

**Refund**
- [ ] 23h59m vs 24h00m boundary
- [ ] Rain exactly at threshold
- [ ] Cancel twice → second call rejected
- [ ] Price changed on the turf after booking → refund uses the booking's stored `price`

**Time**
- [ ] Store UTC `Date`s, derive local display using the turf timezone (luxon). Never compare local strings with UTC dates.

---

## 8. Suggested folder structure

```
turfup/
├─ server/
│  ├─ src/
│  │  ├─ app.js · server.js
│  │  ├─ config/        env.js · db.js
│  │  ├─ models/        User.js · Turf.js · Booking.js
│  │  ├─ routes/        auth · turfs · bookings · owner
│  │  ├─ controllers/
│  │  ├─ services/      geocoding · weather · slots · refund · booking
│  │  ├─ middleware/    auth.js · validate.js · errorHandler.js
│  │  └─ utils/         time.js · HttpError.js
│  └─ tests/            refund.test.js · booking.concurrency.test.js · slots.test.js
├─ client/
│  └─ src/ pages/ · components/ · api/ · context/AuthContext.jsx
└─ README.md
```
Keep controllers thin; put business rules in `services/` so they are testable and easy to explain.

---

## 9. Timeline (adapt to your session length)

| Phase | Goal | Push |
|---|---|---|
| 0 | Repo, scaffold, Atlas cluster, **deploy "hello world" for both FE and BE**, CORS + env vars working | ✔ |
| 1 | Auth + Turf create/list/edit (owner check) + geocoding | ✔ |
| 2 | Slot generation + booking + unique index | ✔ |
| 3 | Weather service + warning dialog + fail-open | ✔ |
| 4 | Cancel quote + cancel + `calculateRefund` **with tests** | ✔ |
| 5 | Concurrency test, README, seed script | ✔ |
| 6 | Stretch (see §10) | ✔ |
| Last 20–30 min | Freeze features, redeploy, smoke-test live URL, rehearse demo | ✔ |

**Deployment gotchas**
- Deploy on day one, not at the end.
- Render free tier sleeps → first request can take ~30–60 s. Hit the backend a few minutes before the demo.
- Atlas: allow network access (`0.0.0.0/0` for the assignment) and use the correct connection string in Render env vars.
- Vercel/Netlify: set `VITE_API_URL`; backend CORS must allow the deployed frontend origin.
- Use JWT in the `Authorization` header (simpler than cross-site cookies on separate domains).

---

## 10. Stretch goals (priority order)

1. **Tests on booking/refund logic**: the brief says this is the one stretch they weight meaningfully. Do it first.
2. **Owner view**: Mongo aggregation → bookings per turf + total revenue (count only non-cancelled, subtract refunds).
3. **Turfs near me**: `2dsphere` index + `$geoNear`, sorted by distance, with browser geolocation.
4. **5-minute slot hold**: `HELD` status with `holdExpiresAt = now + 5m`. Treat expired holds as free **lazily at read/write time** (don't rely on Mongo TTL, which can lag ~60 s). Before inserting, flip any expired hold for that slot to `EXPIRED / isActive:false`.

---

## 11. How to stand out

1. **Concurrency proof.** Add a script/test that fires ~20 parallel booking requests for one slot and asserts exactly one success. Mention it in the README and **run it live in the demo**.
2. **Table-driven refund tests**: every row in the refund table + boundaries (24h, 23:59, rain = 60, started, weather unknown).
3. **Explain every refund.** Return and display `{percent, amount, reason, rainChanceUsed}`. e.g. "100% refunded, rain check: 72% rain chance".
4. **Weather resilience, visibly.** Timeout, cache, stale fallback, and a "weather unavailable" state. Be ready to show it working with the API blocked (e.g. wrong URL via env var).
5. **Quote vs execute.** Show refund preview, then recompute on the server on cancel so a tampered client can't change the amount.
6. **Standard error format** (`{ error: { code, message } }`) with correct status codes: 400/401/403/404/409/422/503.
7. **README that sells your thinking**: data model, an "Edge cases handled" table, "Decisions & trade-offs" (why partial unique index, why fail-open weather, why UTC storage), "Known limitations / what I'd do next" (real payments, idempotency keys, Redis cache, rate limiting, refresh tokens, overnight slots, multi-timezone UI).
8. **Seed script** (`npm run seed`): 2 users, 3 turfs, a few bookings → demo is instant and repeatable.
9. **Small hardening**: helmet, rate-limit on auth routes, input validation with zod, no secrets in the repo (`.env.example`).
10. **Clean git history**: small commits with clear messages, pushed hourly (they can see your process).

---

## 12. Demo & walkthrough script (5–8 min)

1. Sign up two users (A = owner, B = player) → show A can edit the turf, B gets `403`.
2. Add a turf with a real address → show geocoded coordinates.
3. Open slots for a date → free/booked/past + rain chance.
4. Book a slot with high rain chance → warning dialog.
5. Run the concurrency script → exactly one winner.
6. Cancel: show refund preview for ≥24h, <24h normal, <24h rainy; started slot blocked.
7. Simulate weather API failure → booking still works.
8. Code walkthrough: `Booking` model index → `booking.service` → `refund.service` + tests → `weather.service` → ownership middleware.
9. Close with limitations and what you'd do next.

---

## 13. README skeleton

```md
# TurfUp
**Live app:** <frontend URL>  ·  **API:** <backend URL>

## Features
## Tech stack & third-party APIs (why Nominatim / Open-Meteo, limits, failure handling)
## Run locally
## Environment variables (.env.example)
## Data model (+ the unique partial index and why)
## Key decisions & edge cases
## Tests (how to run, incl. concurrency test)
## Known limitations / what I'd do with more time
```
