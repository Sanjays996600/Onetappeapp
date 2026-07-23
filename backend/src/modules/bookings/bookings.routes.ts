// ============================================================================
// BOOKINGS MODULE — package selection -> slot -> booking -> live tracking.
// ----------------------------------------------------------------------------
// Endpoints (all customer-side, all scoped to req.user.id):
//   GET  /bookings/slots?date=YYYY-MM-DD   available time slots for a day
//   POST /bookings                          create booking (PENDING_PAYMENT)
//   GET  /bookings                          my booking history
//   GET  /bookings/:id                      one of MY bookings (404 otherwise)
//   GET  /bookings/:id/tracking             worker live location + ETA
//   POST /bookings/:id/cancel               cancel before work starts
//
// PRICE INTEGRITY: the amount is copied from ServicePackage on the server.
// The client never sends a price — a tampered app cannot book ₹199 as ₹1.
// ============================================================================
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { requireAuth, requireProfile } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { ApiError } from '../../middleware/errors';
import { estimateEtaMinutes, haversineKm } from '../../lib/geo';

export const bookingsRouter = Router();
bookingsRouter.use(requireAuth, requireProfile);

const idParamSchema = z.object({ id: z.string().uuid() });

// Serviceable hours: first slot 08:00, last slot start 18:00 (hourly).
const DAY_START_HOUR = 8;
const DAY_END_HOUR = 18;

// ---------------------------------------------------------------------------
// GET /bookings/slots?date=YYYY-MM-DD — the date & time selection screen.
// Past slots for "today" are excluded; slots need >= 2h lead time.
// ---------------------------------------------------------------------------
bookingsRouter.get(
  '/slots',
  validate('query', z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) })),
  async (req, res, next) => {
    try {
      const { date } = req.query as { date: string };
      const minStart = Date.now() + 2 * 3600 * 1000; // 2-hour lead time

      const slots: { start: string; label: string; available: boolean }[] = [];
      for (let h = DAY_START_HOUR; h <= DAY_END_HOUR; h++) {
        const start = new Date(`${date}T${String(h).padStart(2, '0')}:00:00+05:30`);
        slots.push({
          start: start.toISOString(),
          label: `${((h + 11) % 12) + 1}:00 ${h < 12 ? 'AM' : 'PM'}`,
          available: start.getTime() >= minStart,
        });
      }
      res.json({ ok: true, data: { date, slots } });
    } catch (err) {
      next(err);
    }
  },
);

// ---------------------------------------------------------------------------
// POST /bookings — create the booking, then the app opens the payment page.
// ---------------------------------------------------------------------------
const createBookingSchema = z.object({
  addressId: z.string().uuid(),
  packageId: z.string().uuid(),
  slotStart: z.coerce.date(),
});

bookingsRouter.post('/', validate('body', createBookingSchema), async (req, res, next) => {
  try {
    const { addressId, packageId, slotStart } = req.body as z.infer<typeof createBookingSchema>;
    const userId = req.user!.id;

    // Ownership check: the address must belong to the CALLER.
    const address = await prisma.address.findFirst({ where: { id: addressId, userId } });
    if (!address) throw ApiError.notFound('Address not found');

    // Package drives price + duration; must belong to a live service.
    const pkg = await prisma.servicePackage.findFirst({
      where: { id: packageId, isActive: true },
      include: { service: true },
    });
    if (!pkg || !pkg.service.isActive) throw ApiError.notFound('Package not found');
    if (pkg.service.comingSoon) throw ApiError.badRequest('This service is launching soon', 'COMING_SOON');

    // Slot sanity: future + at least 2h lead time.
    if (slotStart.getTime() < Date.now() + 2 * 3600 * 1000) {
      throw ApiError.badRequest('Slot must be at least 2 hours from now', 'SLOT_TOO_SOON');
    }

    // One live booking at a time per customer keeps assignment simple.
    const activeCount = await prisma.booking.count({
      where: {
        userId,
        status: { in: ['PENDING_PAYMENT', 'PAID', 'ASSIGNING', 'ASSIGNED', 'WORKER_EN_ROUTE', 'IN_PROGRESS'] },
      },
    });
    if (activeCount > 0) {
      throw ApiError.conflict('You already have an active booking', 'ACTIVE_BOOKING_EXISTS');
    }

    const booking = await prisma.booking.create({
      data: {
        userId,
        addressId,
        serviceId: pkg.serviceId,
        packageId,
        scheduledDate: new Date(slotStart.toISOString().slice(0, 10)),
        slotStart,
        amountInr: pkg.priceInr, // server-side price snapshot
        status: 'PENDING_PAYMENT',
      },
      include: { service: { select: { name: true } }, package: { select: { name: true, durationMinutes: true } } },
    });

    res.status(201).json({ ok: true, data: { booking, nextStep: 'PAYMENT' } });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// GET /bookings — my history (newest first)
// ---------------------------------------------------------------------------
bookingsRouter.get('/', async (req, res, next) => {
  try {
    const bookings = await prisma.booking.findMany({
      where: { userId: req.user!.id },
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: {
        service: { select: { name: true } },
        package: { select: { name: true, durationMinutes: true } },
        rating: { select: { workerStars: true } },
      },
    });
    res.json({ ok: true, data: bookings });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// GET /bookings/:id — a single booking, only if it's MINE (else 404)
// ---------------------------------------------------------------------------
bookingsRouter.get('/:id', validate('params', idParamSchema), async (req, res, next) => {
  try {
    const booking = await prisma.booking.findFirst({
      where: { id: req.params.id, userId: req.user!.id }, // owner filter
      include: {
        service: { select: { name: true } },
        package: { select: { name: true, durationMinutes: true } },
        address: true,
        payment: { select: { status: true, providerOrderId: true } },
        worker: {
          select: {
            // Customer sees worker name + rating, never worker phone/email.
            ratingAvg: true,
            ratingCount: true,
            user: { select: { fullName: true } },
          },
        },
        rating: true,
      },
    });
    if (!booking) throw ApiError.notFound('Booking not found');
    res.json({ ok: true, data: booking });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// GET /bookings/:id/tracking — "your house help is on the way" screen.
// Live worker coordinates + distance + ETA; only while relevant states last.
// ---------------------------------------------------------------------------
bookingsRouter.get('/:id/tracking', validate('params', idParamSchema), async (req, res, next) => {
  try {
    const booking = await prisma.booking.findFirst({
      where: { id: req.params.id, userId: req.user!.id },
      include: { address: true, worker: { include: { user: { select: { fullName: true } } } } },
    });
    if (!booking) throw ApiError.notFound('Booking not found');

    if (!['ASSIGNED', 'WORKER_EN_ROUTE', 'IN_PROGRESS'].includes(booking.status) || !booking.worker) {
      res.json({ ok: true, data: { status: booking.status, tracking: null } });
      return;
    }

    const w = booking.worker;
    const hasLocation = w.currentLat != null && w.currentLng != null;
    const distanceKm = hasLocation
      ? haversineKm(booking.address.latitude, booking.address.longitude, w.currentLat!, w.currentLng!)
      : null;

    res.json({
      ok: true,
      data: {
        status: booking.status,
        tracking: {
          workerName: w.user.fullName,
          workerRating: w.ratingAvg,
          workerLat: w.currentLat,
          workerLng: w.currentLng,
          distanceKm: distanceKm != null ? Math.round(distanceKm * 100) / 100 : null,
          etaMinutes: distanceKm != null ? estimateEtaMinutes(distanceKm) : null,
          reachDeadline: booking.reachDeadline, // worker must arrive by this
          jobStartedAt: booking.jobStartedAt,
          jobEndsAt: booking.jobEndsAt, // drives the countdown timer UI
        },
      },
    });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// POST /bookings/:id/cancel — allowed until the job actually starts
// ---------------------------------------------------------------------------
bookingsRouter.post(
  '/:id/cancel',
  validate('params', idParamSchema),
  validate('body', z.object({ reason: z.string().trim().max(300).optional() })),
  async (req, res, next) => {
    try {
      const cancellable = ['PENDING_PAYMENT', 'PAID', 'ASSIGNING', 'ASSIGNED', 'WORKER_EN_ROUTE'];
      // Atomic guard: owner + cancellable state in the WHERE clause.
      const result = await prisma.booking.updateMany({
        where: { id: req.params.id, userId: req.user!.id, status: { in: cancellable as never } },
        data: {
          status: 'CANCELLED',
          cancelledAt: new Date(),
          cancelReason: (req.body as { reason?: string }).reason ?? 'Cancelled by customer',
        },
      });
      if (result.count === 0) {
        throw ApiError.conflict('Booking cannot be cancelled at this stage', 'NOT_CANCELLABLE');
      }
      // Withdraw any open offers so workers stop seeing the job.
      await prisma.jobOffer.updateMany({
        where: { bookingId: req.params.id, status: 'OFFERED' },
        data: { status: 'WITHDRAWN' },
      });
      // NOTE(payments): if a payment was captured, trigger the refund flow
      // here per your cancellation policy (see payments module TODO).
      res.json({ ok: true, data: { cancelled: true } });
    } catch (err) {
      next(err);
    }
  },
);
