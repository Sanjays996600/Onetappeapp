// ============================================================================
// USERS MODULE — sign-up completion, own-profile reads, Service PIN access.
// ----------------------------------------------------------------------------
// Screens served:
//   * Sign-Up page (full name / DOB / email)  -> POST /users/me/profile
//   * Profile screen                          -> GET  /users/me
//   * "Your job-start PIN" card               -> GET  /users/me/service-pin
//
// ISOLATION: every endpoint here operates on req.user.id only. There is
// deliberately NO GET /users/:id — one customer can never fetch another.
// ============================================================================
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { requireAuth } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { ApiError } from '../../middleware/errors';
import { decryptServicePin, encryptServicePin, generateServicePin } from '../../lib/crypto';

export const usersRouter = Router();
usersRouter.use(requireAuth);

// ---------------------------------------------------------------------------
// GET /users/me — own profile only (never exposes other users)
// ---------------------------------------------------------------------------
usersRouter.get('/me', async (req, res, next) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.id },
      select: {
        id: true,
        phone: true,
        fullName: true,
        dob: true,
        email: true,
        role: true,
        profileComplete: true,
        createdAt: true,
      },
    });
    res.json({ ok: true, data: user });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// POST /users/me/profile — the Sign-Up screen submit.
// Fills fullName + dob + email and mints the permanent 4-digit Service PIN.
// After this, the app moves the user to the address-selection screen.
// ---------------------------------------------------------------------------
const profileSchema = z.object({
  fullName: z.string().trim().min(2).max(80),
  dob: z.coerce.date().refine(
    (d) => {
      const age = (Date.now() - d.getTime()) / (365.25 * 24 * 3600 * 1000);
      return age >= 18 && age <= 100; // account holders must be adults
    },
    { message: 'You must be between 18 and 100 years old' },
  ),
  email: z.string().trim().toLowerCase().email().max(120),
});

usersRouter.post('/me/profile', validate('body', profileSchema), async (req, res, next) => {
  try {
    const { fullName, dob, email } = req.body as z.infer<typeof profileSchema>;

    // Email must be unique across accounts (checked before write for a
    // friendly error; the DB unique constraint is the real guarantee).
    const emailTaken = await prisma.user.findFirst({
      where: { email, id: { not: req.user!.id } },
      select: { id: true },
    });
    if (emailTaken) throw ApiError.conflict('This email is already in use', 'EMAIL_TAKEN');

    const existing = await prisma.user.findUnique({
      where: { id: req.user!.id },
      select: { servicePinEnc: true },
    });

    const user = await prisma.user.update({
      where: { id: req.user!.id },
      data: {
        fullName,
        dob,
        email,
        // Mint the PIN exactly once; a profile edit never rotates it.
        servicePinEnc: existing?.servicePinEnc ?? encryptServicePin(generateServicePin()),
      },
      select: { id: true, fullName: true, dob: true, email: true, profileComplete: true },
    });

    res.json({ ok: true, data: { user, nextStep: 'ADD_ADDRESS' } });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// GET /users/me/service-pin — the "same OTP for every order".
// Only the account owner can read it (worker apps verify it server-side and
// never see the expected value).
// ---------------------------------------------------------------------------
usersRouter.get('/me/service-pin', async (req, res, next) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.id },
      select: { servicePinEnc: true },
    });
    if (!user?.servicePinEnc) {
      throw ApiError.badRequest('Complete your profile first', 'PROFILE_INCOMPLETE');
    }
    res.json({ ok: true, data: { servicePin: decryptServicePin(user.servicePinEnc) } });
  } catch (err) {
    next(err);
  }
});
