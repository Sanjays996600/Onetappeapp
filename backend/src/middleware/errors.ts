// ============================================================================
// Error handling — typed API errors + the single global error handler.
// ----------------------------------------------------------------------------
// SECURITY NOTE: "not yours" and "does not exist" both return 404 for
// customer resources. Returning 403 would confirm to an attacker that the
// resource id exists (enumeration leak). Use ApiError.notFound() for both.
// ============================================================================
import { NextFunction, Request, Response } from 'express';
import { env } from '../config/env';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }

  static badRequest(message: string, code = 'BAD_REQUEST') {
    return new ApiError(400, code, message);
  }
  static unauthorized(message = 'Authentication required') {
    return new ApiError(401, 'UNAUTHORIZED', message);
  }
  static forbidden(message = 'Not allowed') {
    return new ApiError(403, 'FORBIDDEN', message);
  }
  /** Use for missing OR foreign-owned resources — identical response, no enumeration. */
  static notFound(message = 'Resource not found') {
    return new ApiError(404, 'NOT_FOUND', message);
  }
  static conflict(message: string, code = 'CONFLICT') {
    return new ApiError(409, code, message);
  }
  static tooMany(message = 'Too many requests, slow down') {
    return new ApiError(429, 'RATE_LIMITED', message);
  }
}

/** Global Express error handler — registered LAST in app.ts. */
export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof ApiError) {
    res.status(err.status).json({ ok: false, error: { code: err.code, message: err.message } });
    return;
  }
  // Unexpected error: log full detail server-side, return a generic message
  // to the client so internals (stack traces, SQL) never leak.
  console.error('[unhandled-error]', err);
  res.status(500).json({
    ok: false,
    error: {
      code: 'INTERNAL',
      message: env.isProd ? 'Something went wrong' : String((err as Error)?.message ?? err),
    },
  });
}
