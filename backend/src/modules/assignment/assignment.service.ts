// ============================================================================
// ASSIGNMENT SERVICE — connects a paid booking to nearby gig workers.
// ----------------------------------------------------------------------------
// Called right after payment success. Steps:
//   1. Load the booking's address coordinates.
//   2. Find ONLINE workers who (a) have the booked service as a skill,
//      (b) reported a location recently, (c) are within the 5 km radius
//      (Haversine), and (d) are not already on an active job.
//   3. Create a JobOffer for each (nearest first), expiring after
//      OFFER_EXPIRY_SECONDS so idle workers don't block the queue.
//   4. Workers see offers in their app; the FIRST to accept wins — the accept
//      endpoint (worker.routes.ts) does the atomic claim.
//
// PRIVACY: offers expose only society name + distance. The exact flat number
// and map pin are revealed to the worker ONLY after acceptance.
// ============================================================================
import { prisma } from '../../lib/prisma';
import { haversineKm } from '../../lib/geo';
import { env } from '../../config/env';

const LOCATION_FRESHNESS_MS = 10 * 60 * 1000; // ignore locations older than 10 min

export async function dispatchBooking(bookingId: string): Promise<{ offered: number }> {
  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    include: { address: true },
  });
  // Only PAID bookings are dispatchable; anything else is a programming error
  // upstream, so bail out quietly and leave the booking untouched.
  if (!booking || booking.status !== 'PAID') return { offered: 0 };

  await prisma.booking.update({ where: { id: bookingId }, data: { status: 'ASSIGNING' } });

  // Candidate pool: online, skilled, fresh location, no active job.
  const candidates = await prisma.workerProfile.findMany({
    where: {
      isOnline: true,
      currentLat: { not: null },
      currentLng: { not: null },
      lastLocationAt: { gte: new Date(Date.now() - LOCATION_FRESHNESS_MS) },
      skills: { some: { serviceId: booking.serviceId } },
      bookings: {
        none: { status: { in: ['ASSIGNED', 'WORKER_EN_ROUTE', 'IN_PROGRESS'] } },
      },
    },
    select: { id: true, currentLat: true, currentLng: true, ratingAvg: true },
  });

  // Radius filter + sort: nearest first, rating breaks ties.
  const nearby = candidates
    .map((w) => ({
      workerId: w.id,
      ratingAvg: w.ratingAvg,
      distanceKm: haversineKm(booking.address.latitude, booking.address.longitude, w.currentLat!, w.currentLng!),
    }))
    .filter((w) => w.distanceKm <= env.workerSearchRadiusKm)
    .sort((a, b) => a.distanceKm - b.distanceKm || b.ratingAvg - a.ratingAvg);

  if (nearby.length === 0) {
    // No one available right now. Booking stays ASSIGNING; ops dashboard /
    // a retry cron should re-run dispatchBooking() a few minutes later.
    return { offered: 0 };
  }

  const expiresAt = new Date(Date.now() + env.offerExpirySeconds * 1000);
  await prisma.jobOffer.createMany({
    data: nearby.map((w) => ({
      bookingId,
      workerId: w.workerId,
      distanceKm: Math.round(w.distanceKm * 100) / 100,
      expiresAt,
    })),
    skipDuplicates: true, // safe re-dispatch: existing (booking,worker) rows kept
  });

  return { offered: nearby.length };
}
