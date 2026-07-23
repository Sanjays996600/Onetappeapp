// ============================================================================
// AUTH MODULE — phone + OTP login (the very first screens of the app).
// ----------------------------------------------------------------------------
// Flow (matches the mobile UX exactly):
//   1. POST /auth/otp/request  { phone }        -> SMS with 6-digit OTP
//   2. POST /auth/otp/verify   { phone, otp }   -> JWT + isNewUser flag
//      * existing user, profile complete  -> app goes straight to Home
//      * new user / incomplete profile    -> app shows the Sign-Up screen
//
// Security properties:
//   * OTP stored only as sha256(otp:phone); 5-minute expiry; single use.
//   * Max 5 wrong attempts per OTP row, then it is dead (re-request needed).
//   * Rate-limited per phone: 3 sends / 10 min, 10 verifies / 10 min.
//   * The response NEVER discloses whether a phone is already registered
//     before OTP verification succeeds — no account enumeration.
// ============================================================================
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { generateOtp, hashOtp, verifyOtpHash } from '../../lib/crypto';
import { sendOtpSms } from '../../lib/sms';
import { validate } from '../../middleware/validate';
import { otpRequestLimiter, otpVerifyLimiter } from '../../middleware/rateLimit';
import { ApiError } from '../../middleware/errors';
import { signAccessToken } from '../../middleware/auth';

const OTP_TTL_MS = 5 * 60 * 1000; // 5 minutes
const MAX_VERIFY_ATTEMPTS = 5;

// Indian mobile in E.164 (+91 followed by 10 digits starting 6-9).
const phoneSchema = z
  .string()
  .regex(/^\+91[6-9]\d{9}$/, 'Phone must be in +91XXXXXXXXXX format');

export const authRouter = Router();

// ---------------------------------------------------------------------------
// 1) Request OTP
// ---------------------------------------------------------------------------
authRouter.post(
  '/otp/request',
  otpRequestLimiter,
  validate('body', z.object({ phone: phoneSchema })),
  async (req, res, next) => {
    try {
      const { phone } = req.body as { phone: string };

      // Invalidate any previous live OTPs for this phone (single active OTP).
      await prisma.otpRequest.updateMany({
        where: { phone, consumedAt: null, expiresAt: { gt: new Date() } },
        data: { expiresAt: new Date() },
      });

      const otp = generateOtp();
      await prisma.otpRequest.create({
        data: {
          phone,
          otpHash: hashOtp(otp, phone),
          expiresAt: new Date(Date.now() + OTP_TTL_MS),
        },
      });

      await sendOtpSms(phone, otp);

      // Same response whether or not the phone belongs to an existing user.
      res.json({ ok: true, data: { message: 'OTP sent', expiresInSeconds: OTP_TTL_MS / 1000 } });
    } catch (err) {
      next(err);
    }
  },
);

// ---------------------------------------------------------------------------
// 2) Verify OTP -> issue JWT, tell the app which screen comes next
// ---------------------------------------------------------------------------
authRouter.post(
  '/otp/verify',
  otpVerifyLimiter,
  validate('body', z.object({ phone: phoneSchema, otp: z.string().regex(/^\d{6}$/) })),
  async (req, res, next) => {
    try {
      const { phone, otp } = req.body as { phone: string; otp: string };

      const record = await prisma.otpRequest.findFirst({
        where: { phone, consumedAt: null, expiresAt: { gt: new Date() } },
        orderBy: { createdAt: 'desc' },
      });
      // Generic message for every failure mode — reveals nothing.
      if (!record || record.attempts >= MAX_VERIFY_ATTEMPTS) {
        throw ApiError.badRequest('Invalid or expired OTP', 'OTP_INVALID');
      }

      if (!verifyOtpHash(otp, phone, record.otpHash)) {
        await prisma.otpRequest.update({
          where: { id: record.id },
          data: { attempts: { increment: 1 } },
        });
        throw ApiError.badRequest('Invalid or expired OTP', 'OTP_INVALID');
      }

      // Mark consumed atomically — guards against double-submit races: only
      // the first request flips consumedAt, the second matches 0 rows.
      const consumed = await prisma.otpRequest.updateMany({
        where: { id: record.id, consumedAt: null },
        data: { consumedAt: new Date() },
      });
      if (consumed.count === 0) throw ApiError.badRequest('Invalid or expired OTP', 'OTP_INVALID');

      // Existing user? If not, create the account shell now; the sign-up
      // screen fills in name/dob/email next.
      let user = await prisma.user.findUnique({ where: { phone } });
      const isNewUser = !user;
      if (!user) {
        user = await prisma.user.create({ data: { phone } });
      }

      const token = signAccessToken(user.id, user.role);
      res.json({
        ok: true,
        data: {
          token,
          isNewUser,
          profileComplete: user.profileComplete,
          user: { id: user.id, phone: user.phone, fullName: user.fullName, role: user.role },
        },
      });
    } catch (err) {
      next(err);
    }
  },
);
