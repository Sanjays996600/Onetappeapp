// ============================================================================
// Shared Prisma client (one connection pool for the whole process).
// Import `prisma` from here — never instantiate PrismaClient elsewhere.
// ============================================================================
import { PrismaClient } from '@prisma/client';

export const prisma = new PrismaClient({
  log: process.env.NODE_ENV === 'production' ? ['warn', 'error'] : ['warn', 'error'],
});
