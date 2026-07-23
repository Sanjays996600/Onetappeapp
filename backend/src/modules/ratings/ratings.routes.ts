// ============================================================================
// RATINGS MODULE — post-job feedback screen.
// ----------------------------------------------------------------------------
// One submission rates BOTH the gig worker and the OneTappe platform, exactly
// as the flow describes. The worker's aggregate (ratingAvg / ratingCount) is
// updated in the same transaction so the numbers can never drift.
//
// Rules enforced:
//   * Only the booking's OWNER can rate it (owner filter in the query).
//   * Only COMPLETED bookings can be rated.
//   * One rating per booking (DB-unique on bookingId + guarded here).
// ============================================================================
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { requireAuth, requireProfile } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { ApiError } from '../../middleware/errors';

export const ratingsRouter = Router();
ratingsRouter.use(requireAuth, requireProfile);

const ratingSchema = z.object({
  workerStars: z.number().int().min(1).max(5),
  workerReview: z.string().trim().max(500).optional(),
  platformStars: z.number().int().min(1).max(5),
  platformReview: z.string().trim().max(500).optional(),
});

// ---------------------------------------------------------------------------
// POST /bookings/:id/rating
// ---------------------------------------------------------------------------
ratingsRouter.post(
  '/:id/rating',
  validate('params', z.object({ id: z.string().uuid() })),
  validate('body', ratingSchema),
  async (req, res, next) => {
    try {
      const body = req.body as z.infer<typeof ratingSchema>;

      const booking = await prisma.booking.findFirst({
        where: { id: req.params.id, userId: req.user!.id }, // owner only
        include: { rating: true },
      });
      if (!booking) throw ApiError.notFound('Booking not found');
      if (booking.status !== 'COMPLETED') {
        throw ApiError.conflict('You can rate only after the job is completed', 'NOT_COMPLETED');
      }
      if (booking.rating) throw ApiError.conflict('This booking is already rated', 'ALREADY_RATED');
      if (!booking.workerId) throw ApiError.conflict('No worker on this booking', 'NO_WORKER');

      const worker = await prisma.workerProfile.findUnique({ where: { id: booking.workerId } });
      if (!worker) throw ApiError.notFound('Worker not found');

      // New aggregate = (avg * count + newStars) / (count + 1)
      const newCount = worker.ratingCount + 1;
      const newAvg = Math.round(((worker.ratingAvg * worker.ratingCount + body.workerStars) / newCount) * 100) / 100;

      const [rating] = await prisma.$transaction([
        prisma.rating.create({
          data: {
            bookingId: booking.id,
            userId: req.user!.id,
            workerId: booking.workerId,
            workerStars: body.workerStars,
            workerReview: body.workerReview,
            platformStars: body.platformStars,
            platformReview: body.platformReview,
          },
        }),
        prisma.workerProfile.update({
          where: { id: booking.workerId },
          data: { ratingAvg: newAvg, ratingCount: newCount },
        }),
      ]);

      res.status(201).json({ ok: true, data: rating });
    } catch (err) {
      next(err);
    }
  },
);
