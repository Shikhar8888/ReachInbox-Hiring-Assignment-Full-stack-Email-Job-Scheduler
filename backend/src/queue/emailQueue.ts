import { Queue } from 'bullmq';
import { redisConnection } from '../lib/redis';

export const EMAIL_QUEUE_NAME = 'email-send-queue';

export const emailQueue = new Queue(EMAIL_QUEUE_NAME, {
  connection: redisConnection,
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: 'exponential', delay: 5000 },
    removeOnComplete: { age: 3600 * 24 * 7, count: 5000 },
    removeOnFail: { age: 3600 * 24 * 30 },
  },
});

interface EnqueueParams {
  emailJobId: string;
  senderId: string;
  scheduledAt: Date;
  // optional suffix so a rate-limit re-schedule can add a *new* BullMQ job
  // for the same EmailJob row without colliding with the original jobId
  jobIdSuffix?: string;
}

/**
 * Adds a delayed BullMQ job for a given EmailJob row.
 *
 * jobId is deterministic (the EmailJob's own id) so that calling this twice
 * for the same row - e.g. once from the schedule API, and again from the
 * boot-time reconciliation pass - is a no-op the second time. BullMQ refuses
 * to add a second job with a jobId already present in the queue, which is
 * exactly the idempotency guarantee we need.
 */
export async function enqueueEmailJob(params: EnqueueParams) {
  const delay = Math.max(0, params.scheduledAt.getTime() - Date.now());
  const jobId = params.jobIdSuffix ? `${params.emailJobId}:${params.jobIdSuffix}` : params.emailJobId;

  await emailQueue.add(
    'send-email',
    { emailJobId: params.emailJobId, senderId: params.senderId },
    { jobId, delay }
  );
}
