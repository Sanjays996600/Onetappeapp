// ============================================================================
// ADDRESSES MODULE — the map + details screen right after sign-up.
// ----------------------------------------------------------------------------
// The app drops a map pin (auto-located via GPS or user-adjusted) giving
// latitude/longitude, then the user fills flat no, society name, nearby
// landmark and pincode below the map.
//
// Completing the FIRST address flips User.profileComplete = true, which is
// what moves the app to the Home screen.
//
// ISOLATION: all queries are `where: { userId: req.user.id }`. A foreign
// address id returns 404 — indistinguishable from "doesn't exist".
// ============================================================================
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { requireAuth } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { ApiError } from '../../middleware/errors';

export const addressesRouter = Router();
addressesRouter.use(requireAuth);

const addressBodySchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  flatNo: z.string().trim().min(1).max(40),
  societyName: z.string().trim().min(2).max(120),
  landmark: z.string().trim().max(120).optional(),
  pincode: z.string().regex(/^\d{6}$/, 'Pincode must be 6 digits'),
  label: z.enum(['Home', 'Work', 'Other']).default('Home'),
});

const idParamSchema = z.object({ id: z.string().uuid() });

// ---------------------------------------------------------------------------
// GET /addresses — the caller's saved addresses only
// ---------------------------------------------------------------------------
addressesRouter.get('/', async (req, res, next) => {
  try {
    const addresses = await prisma.address.findMany({
      where: { userId: req.user!.id },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
    });
    res.json({ ok: true, data: addresses });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// POST /addresses — save the address; first one completes onboarding
// ---------------------------------------------------------------------------
addressesRouter.post('/', validate('body', addressBodySchema), async (req, res, next) => {
  try {
    const body = req.body as z.infer<typeof addressBodySchema>;
    const userId = req.user!.id;

    // Sign-up details must exist before the address step (matches app order).
    const me = await prisma.user.findUnique({
      where: { id: userId },
      select: { fullName: true, email: true },
    });
    if (!me?.fullName || !me.email) {
      throw ApiError.badRequest('Complete the sign-up form first', 'PROFILE_INCOMPLETE');
    }

    const count = await prisma.address.count({ where: { userId } });

    const [address] = await prisma.$transaction([
      prisma.address.create({
        data: { ...body, userId, isDefault: count === 0 },
      }),
      // First address => onboarding done => Home screen unlocks.
      prisma.user.update({ where: { id: userId }, data: { profileComplete: true } }),
    ]);

    res.status(201).json({ ok: true, data: { address, nextStep: 'HOME' } });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// PUT /addresses/:id — edit own address only
// ---------------------------------------------------------------------------
addressesRouter.put(
  '/:id',
  validate('params', idParamSchema),
  validate('body', addressBodySchema.partial()),
  async (req, res, next) => {
    try {
      // updateMany + owner filter => a foreign id updates 0 rows; report 404.
      const result = await prisma.address.updateMany({
        where: { id: req.params.id, userId: req.user!.id },
        data: req.body,
      });
      if (result.count === 0) throw ApiError.notFound('Address not found');

      const address = await prisma.address.findUnique({ where: { id: req.params.id } });
      res.json({ ok: true, data: address });
    } catch (err) {
      next(err);
    }
  },
);

// ---------------------------------------------------------------------------
// DELETE /addresses/:id — delete own address (blocked if a live booking uses it)
// ---------------------------------------------------------------------------
addressesRouter.delete('/:id', validate('params', idParamSchema), async (req, res, next) => {
  try {
    const inUse = await prisma.booking.count({
      where: {
        addressId: req.params.id,
        userId: req.user!.id,
        status: { in: ['PENDING_PAYMENT', 'PAID', 'ASSIGNING', 'ASSIGNED', 'WORKER_EN_ROUTE', 'IN_PROGRESS'] },
      },
    });
    if (inUse > 0) throw ApiError.conflict('Address is used by an active booking', 'ADDRESS_IN_USE');

    const result = await prisma.address.deleteMany({
      where: { id: req.params.id, userId: req.user!.id },
    });
    if (result.count === 0) throw ApiError.notFound('Address not found');
    res.json({ ok: true, data: { deleted: true } });
  } catch (err) {
    next(err);
  }
});
