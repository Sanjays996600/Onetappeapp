// ============================================================================
// Process entry point — boot the HTTP server + housekeeping timers.
// ============================================================================
import { createApp } from './app';
import { env } from './config/env';
import { prisma } from './lib/prisma';

const app = createApp();

// ---------------------------------------------------------------------------
// Housekeeping loop (runs every 60s):
//  * expire stale job offers so worker apps stop showing dead cards
//  * re-dispatch PAID/ASSIGNING bookings that still have no accepted worker
// In a multi-instance deployment move this into a single worker process or a
// distributed-lock cron so it doesn't run N times.
// ---------------------------------------------------------------------------
async function housekeeping() {
  try {
    await prisma.jobOffer.updateMany({
      where: { status: 'OFFERED', expiresAt: { lt: new Date() } },
      data: { status: 'EXPIRED' },
    });

    const stuck = await prisma.booking.findMany({
      where: {
        status: 'ASSIGNING',
        offers: { none: { status: { in: ['OFFERED', 'ACCEPTED'] } } },
      },
      select: { id: true },
      take: 20,
    });
    if (stuck.length > 0) {
      // Reset to PAID so dispatchBooking() will pick them up again.
      const { dispatchBooking } = await import('./modules/assignment/assignment.service');
      for (const b of stuck) {
        await prisma.booking.update({ where: { id: b.id }, data: { status: 'PAID' } });
        await dispatchBooking(b.id);
      }
    }
  } catch (err) {
    console.error('[housekeeping] error', err);
  }
}

const server = app.listen(env.port, () => {
  console.log(`[onetappe-api] listening on :${env.port} (${env.nodeEnv})`);
});
const timer = setInterval(housekeeping, 60 * 1000);

// Graceful shutdown: stop accepting connections, flush DB pool.
async function shutdown(signal: string) {
  console.log(`[onetappe-api] ${signal} received, shutting down`);
  clearInterval(timer);
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
