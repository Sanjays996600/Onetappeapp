// ============================================================================
// Authentication & authorization middleware.
// ----------------------------------------------------------------------------
// * requireAuth      — validates the JWT, loads the user, attaches req.user.
//                      EVERY route except /auth/* and /payments/webhook uses it.
// * requireRole      — gates worker-only / admin-only routes.
// * requireProfile   — customer routes that need a completed profile.
//
// DATA-ISOLATION RULE FOR ALL HANDLERS: derive the user id ONLY from
// req.user.id (set here from the verified token). Never accept a userId from
// the request body/params for ownership decisions.
// ============================================================================
import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { UserRole } from '@prisma/client';
import { env } from '../config/env';
import { prisma } from '../lib/prisma';
import { ApiError } from './errors';

export interface AuthUser {
  id: string;
  phone: string;
  role: UserRole;
  profileComplete: boolean;
}

// Augment Express's Request with the authenticated user.
declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

interface TokenPayload {
  sub: string; // user id
  role: UserRole;
}

export function signAccessToken(userId: string, role: UserRole): string {
  const payload: TokenPayload = { sub: userId, role };
  return jwt.sign(payload, env.jwtSecret, { expiresIn: env.jwtExpiresIn } as jwt.SignOptions);
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  try {
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) throw ApiError.unauthorized();

    let payload: TokenPayload;
    try {
      payload = jwt.verify(header.slice(7), env.jwtSecret) as TokenPayload;
    } catch {
      throw ApiError.unauthorized('Invalid or expired token');
    }

    // Re-load the user on every request so deactivated/deleted accounts are
    // cut off immediately, not at token expiry.
    const user = await prisma.user.findUnique({ where: { id: payload.sub } });
    if (!user) throw ApiError.unauthorized('Account no longer exists');

    req.user = {
      id: user.id,
      phone: user.phone,
      role: user.role,
      profileComplete: user.profileComplete,
    };
    next();
  } catch (err) {
    next(err);
  }
}

/** Restrict a route to specific roles (e.g. WORKER-only job endpoints). */
export function requireRole(...roles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) return next(ApiError.unauthorized());
    if (!roles.includes(req.user.role)) return next(ApiError.forbidden());
    next();
  };
}

/** Customer routes that only make sense after sign-up + address are done. */
export function requireProfile(req: Request, _res: Response, next: NextFunction) {
  if (!req.user) return next(ApiError.unauthorized());
  if (!req.user.profileComplete) {
    return next(ApiError.forbidden('Complete your profile before using this feature'));
  }
  next();
}
