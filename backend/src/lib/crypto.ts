// ============================================================================
// Crypto helpers — OTP generation/hashing and Service-PIN encryption.
// ----------------------------------------------------------------------------
// * Login OTPs: 6 random digits, stored only as sha256(otp + phone). Even a
//   full DB leak cannot be replayed because the raw OTP is never persisted.
// * Service PIN: the customer's permanent 4-digit job-start code. It must be
//   re-displayable to its OWNER (they read it out to the worker on arrival),
//   so it is AES-256-GCM encrypted with a server-side key rather than hashed.
//   Decryption happens only inside the authenticated "GET my PIN" endpoint.
// * All comparisons use timingSafeEqual to prevent timing attacks.
// ============================================================================
import crypto from 'crypto';
import { env } from '../config/env';

// --- Login OTP ---------------------------------------------------------------

/** 6-digit numeric OTP, cryptographically random (never Math.random). */
export function generateOtp(): string {
  return crypto.randomInt(100000, 1000000).toString();
}

/** Hash an OTP bound to the phone number so a hash can't be replayed cross-user. */
export function hashOtp(otp: string, phone: string): string {
  return crypto.createHash('sha256').update(`${otp}:${phone}`).digest('hex');
}

/** Constant-time comparison of a submitted OTP against the stored hash. */
export function verifyOtpHash(otp: string, phone: string, storedHash: string): boolean {
  const a = Buffer.from(hashOtp(otp, phone), 'hex');
  const b = Buffer.from(storedHash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// --- Service PIN (permanent job-start code) -----------------------------------

/** 4-digit PIN generated once when the customer completes sign-up. */
export function generateServicePin(): string {
  return crypto.randomInt(1000, 10000).toString();
}

/** AES-256-GCM encrypt. Output format: iv.ciphertext.authTag (hex, dot-joined). */
export function encryptServicePin(pin: string): string {
  const key = Buffer.from(env.servicePinKey, 'hex');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(pin, 'utf8'), cipher.final()]);
  return `${iv.toString('hex')}.${enc.toString('hex')}.${cipher.getAuthTag().toString('hex')}`;
}

/** Decrypt a stored PIN. Throws if the payload was tampered with (GCM auth). */
export function decryptServicePin(payload: string): string {
  const [ivHex, encHex, tagHex] = payload.split('.');
  const key = Buffer.from(env.servicePinKey, 'hex');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  return Buffer.concat([decipher.update(Buffer.from(encHex, 'hex')), decipher.final()]).toString('utf8');
}

/** Constant-time PIN comparison used when a worker submits the customer's PIN. */
export function pinsMatch(submitted: string, actual: string): boolean {
  const a = Buffer.from(submitted);
  const b = Buffer.from(actual);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// --- Payment signature (Razorpay-style HMAC) -----------------------------------

/** Verify gateway callback signature: HMAC-SHA256(orderId|paymentId, keySecret). */
export function verifyPaymentSignature(orderId: string, paymentId: string, signature: string): boolean {
  const expected = crypto
    .createHmac('sha256', env.payment.keySecret)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
