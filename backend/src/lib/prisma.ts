import { PrismaClient } from '@prisma/client';

// Single shared Prisma client instance. Postgres is the source of truth for
// job/campaign state - Redis/BullMQ only holds *scheduling* state (delayed
// jobs), which is what makes the boot-time reconciliation in
// queue/reconcile.ts possible.
export const prisma = new PrismaClient();
