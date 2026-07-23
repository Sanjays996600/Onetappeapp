# OneTappe — Home Services Platform

One tap to book trusted home help: house help now; appliance engineer (30-min arrival), elder care and child care launching soon.

This monorepo contains:

| Directory | What it is |
|---|---|
| `backend/` | REST API — Node.js + Express + TypeScript + Prisma (PostgreSQL). Serves BOTH the customer app and the gig-worker app. |
| `mobile/` | Customer app — React Native (Expo) + TypeScript. Every screen of the user journey. |

---

## 1. The user journey → where it lives in code

Every step of the product flow maps to specific files, so bugs can be traced screen-by-screen:

| # | Journey step | Mobile screen | Backend endpoint(s) |
|---|---|---|---|
| 0 | App opens, OneTappe logo loads | `mobile/src/screens/SplashScreen.tsx` | `GET /users/me` (route decision) |
| 1 | Enter phone number | `PhoneLoginScreen.tsx` | `POST /auth/otp/request` |
| 2 | OTP sent + verified; server checks new vs existing user | `OtpVerifyScreen.tsx` | `POST /auth/otp/verify` |
| 3 | New user → sign-up: full name, DOB, email | `SignupScreen.tsx` | `POST /users/me/profile` |
| 4 | Auto-move to address: map auto-detect + flat no, society, nearby, pincode | `AddressSetupScreen.tsx` | `POST /addresses` (first address unlocks Home) |
| 5 | Auto-move to Home: House Help live; Appliance Engineer / Elder Care / Child Care "coming soon" | `HomeScreen.tsx` | `GET /services` |
| 6 | Select House Help → 2 hrs ₹199 / 4 hrs ₹399 | `PackageSelectScreen.tsx` | `GET /services/:id/packages` |
| 7 | Pick date + time slot | `SlotSelectScreen.tsx` | `GET /bookings/slots`, `POST /bookings` |
| 8 | Payment page | `PaymentScreen.tsx` | `POST /payments/order`, `POST /payments/confirm`, `POST /payments/webhook` |
| 9 | Server finds gig workers within **5 km** of the address and offers the job | — (server-side) | `backend/src/modules/assignment/assignment.service.ts` |
| 10 | A worker accepts → app shows helper location + ETA; worker has **30 min** to reach | `TrackingScreen.tsx` | `GET /bookings/:id/tracking`, worker: `POST /worker/offers/:id/accept`, `POST /worker/location` |
| 11 | At the door, customer shares their permanent **Service PIN** ("same OTP for every order"); worker submits it; job + timer start | `TrackingScreen.tsx` (PIN card) | `GET /users/me/service-pin`, worker: `POST /worker/jobs/:bookingId/start` |
| 12 | Timer runs for the booked duration; worker completes | `TrackingScreen.tsx` (countdown) | `POST /worker/jobs/:bookingId/complete` |
| 13 | Customer rates the worker AND the OneTappe service | `RatingScreen.tsx` | `POST /bookings/:id/rating` (updates worker's aggregate rating) |

### Booking status machine

```
PENDING_PAYMENT → PAID → ASSIGNING → ASSIGNED → WORKER_EN_ROUTE → IN_PROGRESS → COMPLETED
        └────────────┴──────────┴─────────┴───────────┘
                     (any of these) → CANCELLED
```

Transitions are enforced server-side with atomic conditional updates (`updateMany` + state in the WHERE clause), so double-taps, races between workers, and replayed webhooks cannot corrupt state.

---

## 2. Security model — "my login sees my data only"

This is the core requirement and it is enforced **by construction**, not by convention:

1. **JWT identity is the only identity.** `requireAuth` (`backend/src/middleware/auth.ts`) verifies the token and sets `req.user`. Handlers derive the user id from `req.user.id` **only** — a `userId` in a request body is stripped by zod validation (`middleware/validate.ts`) before it can reach a query.
2. **Owner filter on every query.** All customer reads/writes are `where: { id, userId: req.user.id }`. There is no `GET /users/:id`, no "list all bookings", no cross-user path at all.
3. **404, never 403, for foreign resources.** Someone probing another user's booking id gets the same 404 as for a nonexistent id — no confirmation the id exists (`middleware/errors.ts`).
4. **Login OTPs**: 6 random digits (CSPRNG), stored only as `sha256(otp:phone)`, 5-minute expiry, single-use (atomic consume), max 5 wrong attempts, and rate limits of 3 sends / 10 min and 10 verifies / 10 min per phone (`middleware/rateLimit.ts`). Responses never reveal whether a phone is registered.
5. **Service PIN** (the permanent job-start code): AES-256-GCM encrypted at rest; decrypted only inside `GET /users/me/service-pin` for its owner. The worker app submits the PIN and the server compares in constant time — the expected value is never sent to any worker.
6. **Worker privacy walls**: before accepting, a worker sees only society name + distance; the flat number, map pin and customer name unlock **only after acceptance**, and the customer's phone number is never exposed. Customers see the worker's name and rating, never their phone.
7. **Payment integrity**: amounts are read from the DB (client never sends a price), gateway callbacks are HMAC-SHA256 verified (constant-time compare), webhook settlement is idempotent, and the webhook route verifies the signature over the **raw** request bytes.
8. **Transport & headers**: `helmet` security headers, JSON body limit (100 kb), trust-proxy configured so rate limiting sees real client IPs. Terminate TLS at the load balancer — never serve this API over plain HTTP in production.
9. **Secrets**: everything sensitive comes from environment variables (`.env` is git-ignored; `.env.example` documents each one). Boot fails fast if a required secret is missing (`config/env.ts`).

---

## 3. Backend layout

```
backend/
├── prisma/
│   ├── schema.prisma        # All models + the security notes per model
│   └── seed.ts              # House Help (₹199/₹399) + coming-soon services
└── src/
    ├── server.ts            # Boot + housekeeping loop (expire offers, re-dispatch)
    ├── app.ts               # Middleware order + route map
    ├── config/env.ts        # Typed env access, fail-fast validation
    ├── lib/
    │   ├── prisma.ts        # Shared DB client
    │   ├── crypto.ts        # OTP hashing, PIN encryption, payment HMAC
    │   ├── geo.ts           # Haversine distance + ETA estimate
    │   └── sms.ts           # SMS provider abstraction (console/msg91/twilio)
    ├── middleware/
    │   ├── auth.ts          # requireAuth / requireRole / requireProfile
    │   ├── validate.ts      # zod validation (strips unknown fields)
    │   ├── rateLimit.ts     # OTP + global limiters
    │   └── errors.ts        # ApiError + global handler (no internals leak)
    └── modules/
        ├── auth/            # OTP request/verify → JWT
        ├── users/           # profile completion, /me, service PIN
        ├── addresses/       # map + details, owner-scoped CRUD
        ├── services/        # catalogue + packages
        ├── bookings/        # slots, create, history, tracking, cancel
        ├── payments/        # order, confirm (signature), webhook
        ├── assignment/      # 5 km radius worker dispatch
        ├── worker/          # gig-worker app API (offers, accept, start via PIN, complete)
        └── ratings/         # worker + platform rating in one submit
```

### Run it locally

```bash
cd backend
cp .env.example .env            # fill in JWT_SECRET and SERVICE_PIN_KEY at minimum
npm install
npx prisma migrate dev          # creates the schema (needs DATABASE_URL up)
npm run prisma:seed             # loads the service catalogue
npm run dev                     # http://localhost:4000, OTPs print to console
```

### Worker accounts

Customers self-register via OTP. Workers are onboarded by ops (KYC, background check) — create the `User` with `role=WORKER` plus a `WorkerProfile` and `WorkerSkill` rows. The worker app then uses the same OTP login and the `/worker/*` endpoints.

---

## 4. Mobile app (customer)

```bash
cd mobile
npm install
# point src/api/client.ts API_BASE_URL at your machine's LAN IP
npm start                        # Expo dev server → scan QR with Expo Go
```

Before release, swap two dev stand-ins (both are marked with comments in code):

* `PaymentScreen.tsx` → replace `openMockCheckout` with `react-native-razorpay`.
* `AddressSetupScreen.tsx` → add `react-native-maps` for a draggable pin (GPS auto-detect already works; the API payload doesn't change).

---

## 5. Production TODO checklist

- [ ] Real SMS provider in `lib/sms.ts` (MSG91/Twilio) — remove the `console` provider.
- [ ] Real Razorpay order creation in `payments.routes.ts` (marked `TODO(integration)`).
- [ ] Refund flow on cancellation of a PAID booking (`bookings.routes.ts` cancel handler).
- [ ] Push notifications (FCM) for offer alerts and status changes — polling works today.
- [ ] Move rate limiters to a Redis store when running >1 API instance.
- [ ] Run the housekeeping loop (`server.ts`) in a single dedicated process/cron.
- [ ] Worker KYC/onboarding admin panel.
- [ ] Auto-complete jobs whose timer elapsed if the worker forgets to tap complete.
