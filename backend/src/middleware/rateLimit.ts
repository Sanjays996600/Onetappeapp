// ============================================================================
// Rate limiting — abuse protection for the OTP endpoints and the API at large.
// ----------------------------------------------------------------------------
// * otpRequestLimiter — max 3 OTP sends per phone per 10 min (stops SMS-bomb
//   abuse and brute-force setup). Keyed by phone when present, else by IP.
// * otpVerifyLimiter  — max 10 verify attempts per 10 min per phone/IP.
// * apiLimiter        — general safety net, 300 req / 5 min per IP.
// In production put these behind a shared store (Redis) so limits hold
// across multiple API instances — see express-rate-limit's RedisStore.
// ============================================================================
import rateLimit from 'express-rate-limit';
import { Request } from 'express';

const phoneOrIp = (req: Request) =>
  (typeof req.body?.phone === 'string' && req.body.phone) || req.ip || 'unknown';

export const otpRequestLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 3,
  keyGenerator: phoneOrIp,
  message: { ok: false, error: { code: 'RATE_LIMITED', message: 'Too many OTP requests. Try again in a few minutes.' } },
  standardHeaders: true,
  legacyHeaders: false,
});

export const otpVerifyLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 10,
  keyGenerator: phoneOrIp,
  message: { ok: false, error: { code: 'RATE_LIMITED', message: 'Too many attempts. Try again later.' } },
  standardHeaders: true,
  legacyHeaders: false,
});

export const apiLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  limit: 300,
  message: { ok: false, error: { code: 'RATE_LIMITED', message: 'Too many requests.' } },
  standardHeaders: true,
  legacyHeaders: false,
});
