// ============================================================================
// PAYMENTS MODULE — Razorpay-style checkout for the booking amount.
// ----------------------------------------------------------------------------
// Flow:
//   1. POST /payments/order { bookingId }   -> create gateway order (server
//      sets the amount from the booking — the client can't choose it).
//   2. Customer pays inside the gateway SDK in the app.
//   3. POST /payments/confirm { orderId, paymentId, signature } -> server
//      verifies the HMAC signature. Only a valid signature marks SUCCESS.
//   4. On success: booking -> PAID, then dispatchBooking() offers the job to
//      workers within 5 km.
//   (/payments/webhook is the server-to-server backup for step 3 in case the
//    app is killed before confirm fires.)
//
// SECURITY: amounts come from the DB; signatures are HMAC-verified with the
// key secret; ownership is enforced on order creation and confirm.
// ============================================================================
import { Router } from 'express';
import { z } from 'zod';
import crypto from 'crypto';
import { prisma } from '../../lib/prisma';
import { requireAuth, requireProfile } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { ApiError } from '../../middleware/errors';
import { verifyPaymentSignature } from '../../lib/crypto';
import { env } from '../../config/env';
import { dispatchBooking } from '../assignment/assignment.service';

export const paymentsRouter = Router();

// ---------------------------------------------------------------------------
// Shared: mark a payment successful and kick off worker assignment.
// Idempotent — safe if confirm AND webhook both fire for the same payment.
// ---------------------------------------------------------------------------
async function settlePayment(providerOrderId: string, providerPaymentId: string) {
  const updated = await prisma.payment.updateMany({
    where: { providerOrderId, status: 'CREATED' }, // idempotency guard
    data: { status: 'SUCCESS', providerPaymentId, verifiedAt: new Date() },
  });
  if (updated.count === 0) return null; // already settled or unknown

  const payment = await prisma.payment.findUnique({ where: { providerOrderId } });
  if (!payment) return null;

  await prisma.booking.update({ where: { id: payment.bookingId }, data: { status: 'PAID' } });

  // Fire-and-forget dispatch; failures are retried by the ops cron, and a
  // dispatch error must never make the customer's payment look failed.
  dispatchBooking(payment.bookingId).catch((e) => console.error('[dispatch] failed', e));
  return payment;
}

// ---------------------------------------------------------------------------
// POST /payments/order — create the gateway order for MY booking
// ---------------------------------------------------------------------------
paymentsRouter.post(
  '/order',
  requireAuth,
  requireProfile,
  validate('body', z.object({ bookingId: z.string().uuid() })),
  async (req, res, next) => {
    try {
      const { bookingId } = req.body as { bookingId: string };

      // Ownership + state check in one query.
      const booking = await prisma.booking.findFirst({
        where: { id: bookingId, userId: req.user!.id, status: 'PENDING_PAYMENT' },
      });
      if (!booking) throw ApiError.notFound('Booking not found or not payable');

      // Reuse an existing open order (user backed out of checkout and retried).
      const existing = await prisma.payment.findUnique({ where: { bookingId } });
      if (existing && existing.status === 'CREATED') {
        res.json({
          ok: true,
          data: { orderId: existing.providerOrderId, amountInr: existing.amountInr, keyId: env.payment.keyId },
        });
        return;
      }

      // TODO(integration): replace with the real Razorpay orders API call:
      //   const order = await razorpay.orders.create({ amount: booking.amountInr * 100, currency: 'INR' })
      // For now we mint a deterministic-format mock order id.
      const providerOrderId = `order_${crypto.randomBytes(12).toString('hex')}`;

      const payment = await prisma.payment.create({
        data: {
          bookingId,
          userId: req.user!.id,
          amountInr: booking.amountInr, // ALWAYS from DB, never from client
          providerOrderId,
        },
      });

      res.status(201).json({
        ok: true,
        data: { orderId: payment.providerOrderId, amountInr: payment.amountInr, keyId: env.payment.keyId },
      });
    } catch (err) {
      next(err);
    }
  },
);

// ---------------------------------------------------------------------------
// POST /payments/confirm — app-side callback after gateway checkout succeeds
// ---------------------------------------------------------------------------
paymentsRouter.post(
  '/confirm',
  requireAuth,
  requireProfile,
  validate(
    'body',
    z.object({
      orderId: z.string().min(4),
      paymentId: z.string().min(4),
      signature: z.string().min(10),
    }),
  ),
  async (req, res, next) => {
    try {
      const { orderId, paymentId, signature } = req.body as {
        orderId: string;
        paymentId: string;
        signature: string;
      };

      // The order must belong to the caller.
      const payment = await prisma.payment.findFirst({
        where: { providerOrderId: orderId, userId: req.user!.id },
      });
      if (!payment) throw ApiError.notFound('Payment not found');

      // Cryptographic proof the gateway approved this exact order+payment.
      if (!verifyPaymentSignature(orderId, paymentId, signature)) {
        await prisma.payment.update({ where: { id: payment.id }, data: { status: 'FAILED' } });
        throw ApiError.badRequest('Payment verification failed', 'SIGNATURE_INVALID');
      }

      await settlePayment(orderId, paymentId);
      res.json({ ok: true, data: { status: 'SUCCESS', bookingId: payment.bookingId, nextStep: 'ASSIGNING_WORKER' } });
    } catch (err) {
      next(err);
    }
  },
);

// ---------------------------------------------------------------------------
// POST /payments/webhook — server-to-server gateway notification (no JWT;
// authenticated by the webhook HMAC instead). Registered with raw-body
// parsing in app.ts because the HMAC covers the exact byte payload.
// ---------------------------------------------------------------------------
paymentsRouter.post('/webhook', async (req, res, next) => {
  try {
    const signature = req.headers['x-razorpay-signature'];
    const rawBody = (req as unknown as { rawBody?: Buffer }).rawBody;
    if (typeof signature !== 'string' || !rawBody) {
      throw ApiError.unauthorized('Missing webhook signature');
    }

    const expected = crypto.createHmac('sha256', env.payment.webhookSecret).update(rawBody).digest('hex');
    const a = Buffer.from(expected);
    const b = Buffer.from(signature);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      throw ApiError.unauthorized('Invalid webhook signature');
    }

    const event = JSON.parse(rawBody.toString('utf8'));
    if (event?.event === 'payment.captured') {
      const entity = event.payload?.payment?.entity;
      if (entity?.order_id && entity?.id) {
        await settlePayment(entity.order_id, entity.id);
      }
    }
    // Always 200 for recognised-but-ignored events so the gateway stops retrying.
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});
