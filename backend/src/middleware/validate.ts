// ============================================================================
// Request validation middleware (zod).
// Every route declares a schema; anything not in the schema is stripped, so
// mass-assignment attacks (e.g. posting `userId` or `status` in a body) are
// impossible by construction.
// ============================================================================
import { NextFunction, Request, Response } from 'express';
import { ZodSchema } from 'zod';
import { ApiError } from './errors';

type Part = 'body' | 'params' | 'query';

export function validate(part: Part, schema: ZodSchema) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const result = schema.safeParse(req[part]);
    if (!result.success) {
      const first = result.error.issues[0];
      return next(
        ApiError.badRequest(`${part}.${first.path.join('.')}: ${first.message}`, 'VALIDATION_ERROR'),
      );
    }
    // Replace with the parsed (typed + stripped) value.
    (req as unknown as Record<Part, unknown>)[part] = result.data;
    next();
  };
}
