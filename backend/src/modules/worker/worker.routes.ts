// ============================================================================
// WORKER MODULE — the gig-worker app's API surface.
// ----------------------------------------------------------------------------
// All routes require role=WORKER. A worker can ONLY see:
//   * offers addressed to them (society + distance only, no flat/pin yet)
//   * bookings assigned to them (full address after acceptance)
// They can never query other workers' offers or other customers' data.
//
// Endpoints:
//   POST /worker/status                     go online / offline
//   POST /worker/location                   push live GPS (every ~15s)
//   GET  /worker/offers                     open offers near me
//   POST /worker/offers/:id/accept          claim the job (first wins, atomic)
//   POST /worker/offers/:id/decline
//   GET  /worker/jobs/active                my current job + full address
//   POST /worker/jobs/:bookingId/start      submit customer's Service PIN ->
//                                           job timer starts
//   POST /worker/jobs/:bookingId/complete   finish (only after timer elapses)
// ============================================================================
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { requireAuth, requireRole } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { ApiError } from '../../middleware/errors';
import { decryptServicePin, pinsMatch } from '../../lib/crypto';
import { env } from '../../config/env';

export const workerRouter = Router();
workerRouter.use(requireAuth, requireRole('WORKER'));

const idParamSchema = z.object({ id: z.string().uuid() });
const bookingParamSchema = z.object({ bookingId: z.string().uuid() });

/** Resolve the caller's WorkerProfile — every handler starts here. */
async function myWorkerProfile(userId: string) {
  const profile = await prisma.workerProfile.findUnique({ where: { userId } });
  if (!profile) throw ApiError.forbidden('Worker profile not found');
  return profile;
}

// ---------------------------------------------------------------------------
// POST /worker/status — online/offline toggle (only online workers get offers)
// ---------------------------------------------------------------------------
workerRouter.post(
  '/status',
  validate('body', z.object({ isOnline: z.boolean() })),
  async (req, res, next) => {
    try {
      const profile = await myWorkerProfile(req.user!.id);
      const updated = await prisma.workerProfile.update({
        where: { id: profile.id },
        data: { isOnline: (req.body as { isOnline: boolean }).isOnline },
        select: { isOnline: true },
      });
      res.json({ ok: true, data: updated });
    } catch (err) {
      next(err);
    }
  },
);

// ---------------------------------------------------------------------------
// POST /worker/location — live GPS ping; feeds assignment + customer tracking
// ---------------------------------------------------------------------------
workerRouter.post(
  '/location',
  validate('body', z.object({ latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180) })),
  async (req, res, next) => {
    try {
      const profile = await myWorkerProfile(req.user!.id);
      const { latitude, longitude } = req.body as { latitude: number; longitude: number };
      await prisma.workerProfile.update({
        where: { id: profile.id },
        data: { currentLat: latitude, currentLng: longitude, lastLocationAt: new Date() },
      });
      res.json({ ok: true, data: { updated: true } });
    } catch (err) {
      next(err);
    }
  },
);

// ---------------------------------------------------------------------------
// GET /worker/offers — MY open offers (privacy-reduced address preview)
// ---------------------------------------------------------------------------
workerRouter.get('/offers', async (req, res, next) => {
  try {
    const profile = await myWorkerProfile(req.user!.id);
    const offers = await prisma.jobOffer.findMany({
      where: { workerId: profile.id, status: 'OFFERED', expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
      include: {
        booking: {
          select: {
            id: true,
            slotStart: true,
            amountInr: true,
            service: { select: { name: true } },
            package: { select: { name: true, durationMinutes: true } },
            // Only coarse locality before acceptance — no flat no, no map pin,
            // no customer name/phone.
            address: { select: { societyName: true, pincode: true } },
          },
        },
      },
    });
    res.json({
      ok: true,
      data: offers.map((o) => ({
        offerId: o.id,
        distanceKm: o.distanceKm,
        expiresAt: o.expiresAt,
        booking: o.booking,
      })),
    });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// POST /worker/offers/:id/accept — FIRST worker to accept wins.
// The race is settled by an atomic conditional update on the booking row.
// ---------------------------------------------------------------------------
workerRouter.post('/offers/:id/accept', validate('params', idParamSchema), async (req, res, next) => {
  try {
    const profile = await myWorkerProfile(req.user!.id);

    // The offer must be mine, open, and unexpired.
    const offer = await prisma.jobOffer.findFirst({
      where: { id: req.params.id, workerId: profile.id, status: 'OFFERED', expiresAt: { gt: new Date() } },
    });
    if (!offer) throw ApiError.notFound('Offer not found or expired');

    const now = new Date();
    const reachDeadline = new Date(now.getTime() + env.workerReachDeadlineMin * 60 * 1000);

    // ATOMIC CLAIM: only succeeds if the booking is still unassigned
    // (status ASSIGNING and no worker). Losers of the race match 0 rows.
    const claimed = await prisma.booking.updateMany({
      where: { id: offer.bookingId, status: 'ASSIGNING', workerId: null },
      data: {
        status: 'ASSIGNED',
        workerId: profile.id,
        assignedAt: now,
        reachDeadline, // 30 minutes to reach and start
      },
    });
    if (claimed.count === 0) {
      await prisma.jobOffer.update({ where: { id: offer.id }, data: { status: 'WITHDRAWN' } });
      throw ApiError.conflict('Job already taken by another worker', 'ALREADY_TAKEN');
    }

    await prisma.$transaction([
      prisma.jobOffer.update({ where: { id: offer.id }, data: { status: 'ACCEPTED' } }),
      // Close every other worker's offer for this booking.
      prisma.jobOffer.updateMany({
        where: { bookingId: offer.bookingId, id: { not: offer.id }, status: 'OFFERED' },
        data: { status: 'WITHDRAWN' },
      }),
      // En-route immediately: the customer's tracking screen goes live.
      prisma.booking.update({ where: { id: offer.bookingId }, data: { status: 'WORKER_EN_ROUTE' } }),
    ]);

    // NOW the worker may see the full address (they own the job).
    const booking = await prisma.booking.findUnique({
      where: { id: offer.bookingId },
      include: {
        address: true, // full: flat no, society, landmark, pin, map coords
        service: { select: { name: true } },
        package: { select: { name: true, durationMinutes: true } },
        user: { select: { fullName: true } }, // first name for the greeting; phone stays hidden
      },
    });

    res.json({ ok: true, data: { booking, reachDeadline } });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// POST /worker/offers/:id/decline
// ---------------------------------------------------------------------------
workerRouter.post('/offers/:id/decline', validate('params', idParamSchema), async (req, res, next) => {
  try {
    const profile = await myWorkerProfile(req.user!.id);
    const result = await prisma.jobOffer.updateMany({
      where: { id: req.params.id, workerId: profile.id, status: 'OFFERED' },
      data: { status: 'DECLINED' },
    });
    if (result.count === 0) throw ApiError.notFound('Offer not found');
    res.json({ ok: true, data: { declined: true } });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// GET /worker/jobs/active — my currently assigned/in-progress job
// ---------------------------------------------------------------------------
workerRouter.get('/jobs/active', async (req, res, next) => {
  try {
    const profile = await myWorkerProfile(req.user!.id);
    const booking = await prisma.booking.findFirst({
      where: { workerId: profile.id, status: { in: ['ASSIGNED', 'WORKER_EN_ROUTE', 'IN_PROGRESS'] } },
      include: {
        address: true,
        service: { select: { name: true } },
        package: { select: { name: true, durationMinutes: true } },
        user: { select: { fullName: true } },
      },
    });
    res.json({ ok: true, data: booking });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// POST /worker/jobs/:bookingId/start — the doorstep handshake.
// The customer reads out their permanent Service PIN; the worker submits it;
// the server (never the worker app) compares it. On success the job timer
// starts: jobEndsAt = now + package.durationMinutes.
// ---------------------------------------------------------------------------
workerRouter.post(
  '/jobs/:bookingId/start',
  validate('params', bookingParamSchema),
  validate('body', z.object({ customerPin: z.string().regex(/^\d{4}$/) })),
  async (req, res, next) => {
    try {
      const profile = await myWorkerProfile(req.user!.id);
      const { customerPin } = req.body as { customerPin: string };

      // The job must be MINE and in an arrivable state.
      const booking = await prisma.booking.findFirst({
        where: {
          id: req.params.bookingId,
          workerId: profile.id, // ownership: assigned to THIS worker
          status: { in: ['ASSIGNED', 'WORKER_EN_ROUTE'] },
        },
        include: { package: true, user: { select: { servicePinEnc: true } } },
      });
      if (!booking) throw ApiError.notFound('Active job not found');
      if (!booking.user.servicePinEnc) {
        throw ApiError.badRequest('Customer PIN unavailable — contact support', 'PIN_MISSING');
      }

      // Server-side constant-time verification. The expected PIN is never
      // sent to the worker app in any response.
      const expected = decryptServicePin(booking.user.servicePinEnc);
      if (!pinsMatch(customerPin, expected)) {
        throw ApiError.badRequest('Incorrect PIN — ask the customer to re-check', 'PIN_INCORRECT');
      }

      const now = new Date();
      const jobEndsAt = new Date(now.getTime() + booking.package.durationMinutes * 60 * 1000);

      await prisma.booking.update({
        where: { id: booking.id },
        data: { status: 'IN_PROGRESS', jobStartedAt: now, jobEndsAt },
      });

      res.json({
        ok: true,
        data: { started: true, jobStartedAt: now, jobEndsAt, durationMinutes: booking.package.durationMinutes },
      });
    } catch (err) {
      next(err);
    }
  },
);

// ---------------------------------------------------------------------------
// POST /worker/jobs/:bookingId/complete — only after the booked time elapses
// ---------------------------------------------------------------------------
workerRouter.post('/jobs/:bookingId/complete', validate('params', bookingParamSchema), async (req, res, next) => {
  try {
    const profile = await myWorkerProfile(req.user!.id);

    const booking = await prisma.booking.findFirst({
      where: { id: req.params.bookingId, workerId: profile.id, status: 'IN_PROGRESS' },
    });
    if (!booking) throw ApiError.notFound('Active job not found');

    // Guard against premature completion: allow a 10-min early-finish grace
    // (customer may release the worker early), block anything earlier.
    const GRACE_MS = 10 * 60 * 1000;
    if (booking.jobEndsAt && Date.now() < booking.jobEndsAt.getTime() - GRACE_MS) {
      throw ApiError.conflict('Job duration has not finished yet', 'TOO_EARLY');
    }

    await prisma.booking.update({
      where: { id: booking.id },
      data: { status: 'COMPLETED', completedAt: new Date() },
    });

    res.json({ ok: true, data: { completed: true } });
  } catch (err) {
    next(err);
  }
});
