// ============================================================================
// SERVICES MODULE — the Home screen catalogue.
// ----------------------------------------------------------------------------
// Public-shape data (names, prices), but still behind auth so only logged-in
// users can browse. Coming-soon services (elder care, child care, appliance
// engineer) are returned with comingSoon=true for the greyed-out cards.
// ============================================================================
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { requireAuth } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { ApiError } from '../../middleware/errors';

export const servicesRouter = Router();
servicesRouter.use(requireAuth);

// ---------------------------------------------------------------------------
// GET /services — Home screen list (live + coming soon)
// ---------------------------------------------------------------------------
servicesRouter.get('/', async (_req, res, next) => {
  try {
    const services = await prisma.service.findMany({
      where: { isActive: true },
      orderBy: { sortOrder: 'asc' },
      select: { id: true, code: true, name: true, description: true, iconKey: true, comingSoon: true },
    });
    res.json({ ok: true, data: services });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// GET /services/:id/packages — e.g. House Help -> [2 hrs ₹199, 4 hrs ₹399]
// ---------------------------------------------------------------------------
servicesRouter.get(
  '/:id/packages',
  validate('params', z.object({ id: z.string().uuid() })),
  async (req, res, next) => {
    try {
      const service = await prisma.service.findFirst({
        where: { id: req.params.id, isActive: true },
        select: { id: true, name: true, comingSoon: true },
      });
      if (!service) throw ApiError.notFound('Service not found');
      if (service.comingSoon) throw ApiError.badRequest('This service is launching soon', 'COMING_SOON');

      const packages = await prisma.servicePackage.findMany({
        where: { serviceId: service.id, isActive: true },
        orderBy: { durationMinutes: 'asc' },
        select: { id: true, name: true, durationMinutes: true, priceInr: true },
      });
      res.json({ ok: true, data: { service, packages } });
    } catch (err) {
      next(err);
    }
  },
);
