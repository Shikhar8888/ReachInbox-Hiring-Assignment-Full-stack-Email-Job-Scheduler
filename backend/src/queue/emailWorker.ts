import { Worker, Job } from 'bullmq';
import { redisConnection } from '../lib/redis';
import { EMAIL_QUEUE_NAME, emailQueue } from './emailQueue';
import { tryConsumeHourlySlot } from './rateLimiter';
import { prisma } from '../lib/prisma';
import { sendMail } from '../services/mailer';
import { notifySlackRateLimitHit } from '../services/slack';
import { indexEmail } from '../services/elastic';
import { env } from '../config/env';
import { logger } from '../lib/logger';

interface EmailJobData {
  emailJobId: string;
  senderId: string;
}

// Statuses from which a job may still be legitimately claimed and sent.
const CLAIMABLE_STATUSES = ['SCHEDULED', 'RATE_LIMITED_DELAYED'] as const;

export const emailWorker = new Worker<EmailJobData>(
  EMAIL_QUEUE_NAME,
  async (job: Job<EmailJobData>) => {
    const { emailJobId, senderId } = job.data;

    // --- Atomic claim (compare-and-set) ---
    // This is the actual duplicate-send guard, not a "find, check in JS,
    // then update" pattern - that has a race window between the read and
    // the write. A single UPDATE ... WHERE status IN (...) is atomic at the
    // database engine level: Postgres row-locks the matching row for the
    // duration of the statement, so if two workers (e.g. one that's merely
    // *stalled*, not actually dead, and got its job re-handed to a second
    // worker) reach this line for the same emailJobId at the same instant,
    // only one UPDATE can possibly match and change the row - the other
    // gets `count: 0` and must not proceed. This covers: two worker
    // instances, a stalled+reclaimed job, a rate-limit retry job racing the
    // original job, and reconciliation racing a live job.
    const claim = await prisma.emailJob.updateMany({
      where: { id: emailJobId, status: { in: [...CLAIMABLE_STATUSES] } },
      data: { status: 'SENDING' },
    });

    if (claim.count !== 1) {
      logger.info({ emailJobId }, 'Claim missed - already claimed/sent/cancelled elsewhere, skipping');
      return;
    }

    const record = await prisma.emailJob.findUnique({
      where: { id: emailJobId },
      include: { sender: true, campaign: true },
    });

    // Extremely unlikely (the row we just claimed was deleted a moment
    // later), but handle it rather than throw on a null dereference below.
    if (!record) {
      logger.error({ emailJobId }, 'Claimed job vanished before send - skipping');
      return;
    }

    // --- Hourly rate limit (per sender, Redis-backed, safe across workers) ---
    const hourlyLimit = record.campaign?.hourlyLimit ?? env.MAX_EMAILS_PER_HOUR_PER_SENDER;
    const now = new Date();
    const { allowed, nextWindowStart } = await tryConsumeHourlySlot(senderId, hourlyLimit, now);

    if (!allowed) {
      // We already hold this row exclusively (status is 'SENDING' - our
      // claim above guaranteed that), so this update just records the
      // outcome; it isn't itself the concurrency guard.
      await prisma.emailJob.update({
        where: { id: emailJobId },
        data: { status: 'RATE_LIMITED_DELAYED' },
      });

      // Real Slack call, deduplicated to one message per sender+hour
      // (see services/slack.ts) so a burst of rate-limited emails doesn't
      // spam the channel.
      await notifySlackRateLimitHit(record.userId, senderId, record.sender.label, now);

      // Do NOT drop or permanently fail the job - reschedule it into the next
      // hour window. We add a *new* BullMQ job (deterministic id per
      // sender/window pair) because the original jobId is already
      // consumed/completed as far as BullMQ is concerned; the EmailJob row
      // (source of truth) carries state forward, and the atomic claim above
      // prevents this same row from ever being sent twice regardless of how
      // many delayed jobs eventually point at it.
      await enqueueRetryAfterRateLimit(emailJobId, senderId, nextWindowStart);
      return;
    }

    try {
      const result = await sendMail({
        sender: record.sender,
        to: record.recipient,
        subject: record.subject,
        html: record.body,
      });

      const sentAt = new Date();
      await prisma.emailJob.update({
        where: { id: emailJobId },
        data: {
          status: 'SENT',
          sentAt,
          messageId: result.messageId ?? null,
          previewUrl: result.previewUrl || null,
        },
      });
      await indexEmail({
        ...record,
        status: 'SENT',
        sentAt,
        senderLabel: record.sender.label,
        senderEmail: record.sender.etherealUser,
      });
    } catch (err: any) {
      const attemptsMade = job.attemptsMade + 1; // this attempt counts even though BullMQ increments after the handler returns/throws
      const maxAttempts = job.opts.attempts ?? 1;
      const isFinalAttempt = attemptsMade >= maxAttempts;

      logger.error({ err, emailJobId, attemptsMade, maxAttempts }, 'Failed to send email');

      await prisma.emailJob.update({
        where: { id: emailJobId },
        data: {
          // Only mark FAILED (terminal) once BullMQ has no retries left.
          // Otherwise put it back in a claimable state so the retry - which
          // re-invokes this same processor after BullMQ's backoff delay -
          // can pass the atomic claim above and actually resend, instead of
          // silently no-op'ing because status was stuck outside the
          // claimable set.
          status: isFinalAttempt ? 'FAILED' : 'SCHEDULED',
          error: String(err?.message ?? err),
          attempts: { increment: 1 },
        },
      });

      if (isFinalAttempt) {
        await indexEmail({
          ...record,
          status: 'FAILED',
          senderLabel: record.sender.label,
          senderEmail: record.sender.etherealUser,
        });
      }

      throw err; // let BullMQ's attempts/backoff actually schedule the retry
    }
  },
  {
    connection: redisConnection,
    concurrency: env.WORKER_CONCURRENCY,
    // BullMQ's rate limiter is Redis-backed and shared by every worker
    // process attached to this queue, so "max 1 job per MIN_DELAY_BETWEEN_EMAILS_MS"
    // holds true even when you scale the worker horizontally - this is what
    // enforces the minimum delay between individual sends. It does NOT
    // depend on an in-memory timer.
    limiter: {
      max: 1,
      duration: env.MIN_DELAY_BETWEEN_EMAILS_MS,
    },
  }
);

async function enqueueRetryAfterRateLimit(emailJobId: string, senderId: string, nextWindowStart: Date) {
  const delay = Math.max(0, nextWindowStart.getTime() - Date.now()) + 1000;
  await emailQueue.add(
    'send-email',
    { emailJobId, senderId },
    { jobId: `${emailJobId}:retry:${nextWindowStart.getTime()}`, delay }
  );
}

emailWorker.on('failed', (job, err) => {
  logger.error({ jobId: job?.id, err: err?.message }, 'Job failed (will retry per backoff policy, or is now exhausted)');
});

emailWorker.on('error', (err) => {
  logger.error({ err }, 'Worker-level error');
});
