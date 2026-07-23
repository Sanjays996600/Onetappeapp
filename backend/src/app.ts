// ============================================================================
// Express application assembly — middleware order matters, read top-down.
// ============================================================================
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { authRouter } from './modules/auth/auth.routes';
import { usersRouter } from './modules/users/users.routes';
import { addressesRouter } from './modules/addresses/addresses.routes';
import { servicesRouter } from './modules/services/services.routes';
import { bookingsRouter } from './modules/bookings/bookings.routes';
import { paymentsRouter } from './modules/payments/payments.routes';
import { workerRouter } from './modules/worker/worker.routes';
import { ratingsRouter } from './modules/ratings/ratings.routes';
import { errorHandler } from './middleware/errors';
import { apiLimiter } from './middleware/rateLimit';

export function createApp() {
  const app = express();

  // Behind a load balancer/reverse proxy in production; needed so req.ip
  // (used by rate limiting) is the real client IP, not the LB's.
  app.set('trust proxy', 1);

  // Security headers (X-Content-Type-Options, HSTS, etc.).
  app.use(helmet());

  // Mobile apps call from native HTTP clients; CORS matters for any web
  // dashboard. Lock `origin` down to your admin/web domains in production.
  app.use(cors({ origin: true }));

  // JSON body parsing. `verify` captures the raw bytes so the payment
  // webhook can HMAC-verify the exact payload the gateway signed.
  app.use(
    express.json({
      limit: '100kb',
      verify: (req, _res, buf) => {
        (req as unknown as { rawBody?: Buffer }).rawBody = buf;
      },
    }),
  );

  // Global rate limit — per-endpoint OTP limits are layered on top in auth.
  app.use(apiLimiter);

  // Liveness probe for the load balancer / k8s.
  app.get('/health', (_req, res) => res.json({ ok: true, service: 'onetappe-api' }));

  // ---- Route map ----------------------------------------------------------
  app.use('/auth', authRouter);          // OTP login (public)
  app.use('/users', usersRouter);        // profile + service PIN (auth)
  app.use('/addresses', addressesRouter);// address book (auth, owner-scoped)
  app.use('/services', servicesRouter);  // catalogue (auth)
  app.use('/bookings', bookingsRouter);  // booking + tracking (auth, owner-scoped)
  app.use('/bookings', ratingsRouter);   // POST /bookings/:id/rating
  app.use('/payments', paymentsRouter);  // order/confirm (auth) + webhook (HMAC)
  app.use('/worker', workerRouter);      // gig-worker app (role WORKER)

  // Unknown route -> uniform 404 (no route enumeration hints).
  app.use((_req, res) => {
    res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Route not found' } });
  });

  // MUST be last.
  app.use(errorHandler);
  return app;
}
