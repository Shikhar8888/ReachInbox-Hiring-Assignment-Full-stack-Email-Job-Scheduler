import { prisma } from '../lib/prisma';
import { emailQueue, enqueueEmailJob } from './emailQueue';
import { logger } from '../lib/logger';

/**
 * Runs once at process boot.
 *
 * Postgres (EmailJob.status) is the durable source of truth for "what still
 * needs to be sent". Redis/BullMQ only holds the *scheduling* mechanism
 * (delayed jobs). In the normal case - app restart, Redis configured with
 * AOF persistence (see docker-compose.yml) - every SCHEDULED job already
 * has a live BullMQ job waiting for its delay to elapse, and this pass is a
 * no-op.
 */
export async function reconcileScheduledJobsOnBoot() {
  await recoverStuckSendingJobs();
  await reenqueueOrphanedPendingJobs();
}

/**
 * Handles the crash-mid-send case: a job that made it past the atomic claim
 * (status flipped to 'SENDING') but the process died before recording an
 * outcome. Left alone, that row would be stuck forever - its status is
 * deliberately outside the claimable set, so no future delivery of that
 * BullMQ job could ever pick it back up (that's the same guard that
 * prevents double-sends in emailWorker.ts).
 *
 * For each such row, we check whether BullMQ still considers the
 * underlying job "in flight" (waiting/delayed/active - i.e. another,
 * still-running process might legitimately still own it) and only reset
 * rows where that isn't the case back to SCHEDULED, so the pass below
 * re-enqueues them.
 *
 * Honest caveat (documented, not hidden): if the crash happened in the
 * narrow window *after* Ethereal accepted the send but *before* the DB
 * commit recorded SENT, this reset will cause a real second send on retry.
 * That is the standard at-least-once trade-off for any system that can't do
 * a single atomic transaction spanning an external SMTP call and a database
 * write - full exactly-once would need an idempotency token the receiving
 * mail system itself de-duplicates on, which Ethereal doesn't provide.
 */
async function recoverStuckSendingJobs() {
  const stuck = await prisma.emailJob.findMany({ where: { status: 'SENDING' } });
  let recovered = 0;

  for (const job of stuck) {
    const bullJob = await emailQueue.getJob(job.id);
    const state = bullJob ? await bullJob.getState() : null;
    const stillInFlight = state === 'active' || state === 'waiting' || state === 'delayed';

    if (!stillInFlight) {
      await prisma.emailJob.update({ where: { id: job.id }, data: { status: 'SCHEDULED' } });
      recovered++;
    }
  }

  if (recovered > 0) {
    logger.warn({ recovered, totalStuck: stuck.length }, 'Recovered EmailJob rows stuck in SENDING after an unclean shutdown');
  }
}

/**
 * Belt-and-suspenders: any EmailJob still SCHEDULED / RATE_LIMITED_DELAYED
 * that has no matching BullMQ job gets re-enqueued with its original
 * scheduledAt. This only does real work in the edge case where Redis's data
 * was actually lost (not just the app restarting) while Postgres survived -
 * the worker's atomic claim means this can never cause a duplicate send
 * even if the job HAD already gone out.
 */
async function reenqueueOrphanedPendingJobs() {
  const pending = await prisma.emailJob.findMany({
    where: { status: { in: ['SCHEDULED', 'RATE_LIMITED_DELAYED'] } },
  });

  let reQueued = 0;
  for (const job of pending) {
    const existing = await emailQueue.getJob(job.id);
    if (!existing) {
      await enqueueEmailJob({
        emailJobId: job.id,
        senderId: job.senderId,
        scheduledAt: job.scheduledAt,
      });
      reQueued++;
    }
  }

  logger.info({ total: pending.length, reQueued }, 'Boot-time scheduler reconciliation complete');
}
