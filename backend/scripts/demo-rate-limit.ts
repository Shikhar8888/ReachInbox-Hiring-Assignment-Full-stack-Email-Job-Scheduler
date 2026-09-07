/**
 * Bonus demo: "Briefly demonstrate how rate limiting / delay behaves under load."
 *
 * Requires Redis running (docker compose up -d redis). Run with:
 *   npm run demo:rate-limit
 *
 * Part 1 simulates a burst of scheduling attempts for a single sender against
 * a deliberately low hourly cap, using the exact same tryConsumeHourlySlot()
 * function the real worker calls - showing the "don't drop, reschedule into
 * the next hour window" behavior described in the README.
 *
 * Part 2 pushes several jobs into a real (temporary) BullMQ queue/worker pair
 * configured with the same Redis-backed limiter used in production, and
 * prints the wall-clock gap between processed jobs - showing the minimum
 * delay between sends holding even though every job was enqueued at once.
 */
import 'dotenv/config';
import { Queue, Worker } from 'bullmq';
import { redisConnection } from '../src/lib/redis';
import { tryConsumeHourlySlot } from '../src/queue/rateLimiter';

const DEMO_QUEUE_NAME = `demo-rate-limit-${Date.now()}`;
const DEMO_SENDER_ID = `demo-sender-${Date.now()}`;
const HOURLY_LIMIT = 5;
const ATTEMPT_COUNT = 12;
const MIN_DELAY_MS = 500;
const JOB_COUNT = 6;

async function demoHourlyCap() {
  console.log(`\n=== Part 1: hourly cap (limit = ${HOURLY_LIMIT}/hr, ${ATTEMPT_COUNT} rapid attempts) ===\n`);

  for (let i = 1; i <= ATTEMPT_COUNT; i++) {
    const { allowed, nextWindowStart } = await tryConsumeHourlySlot(DEMO_SENDER_ID, HOURLY_LIMIT);
    if (allowed) {
      console.log(`  [#${String(i).padStart(2, '0')}] ALLOWED      -> would send now`);
    } else {
      console.log(
        `  [#${String(i).padStart(2, '0')}] RATE-LIMITED -> not dropped, rescheduled to ${nextWindowStart.toISOString()}`
      );
    }
  }
}

async function demoMinDelay() {
  console.log(`\n=== Part 2: minimum ${MIN_DELAY_MS}ms delay between sends (${JOB_COUNT} jobs enqueued at once) ===\n`);

  const queue = new Queue(DEMO_QUEUE_NAME, { connection: redisConnection });
  const timestamps: number[] = [];

  const worker = new Worker(
    DEMO_QUEUE_NAME,
    async (job) => {
      const now = Date.now();
      const gap = timestamps.length === 0 ? 0 : now - timestamps[timestamps.length - 1];
      timestamps.push(now);
      console.log(`  processed ${job.id}  (+${gap}ms since previous)`);
    },
    {
      connection: redisConnection,
      concurrency: 5, // same as WORKER_CONCURRENCY default - the limiter still holds
      limiter: { max: 1, duration: MIN_DELAY_MS },
    }
  );

  await new Promise<void>((resolve) => worker.on('ready', () => resolve()));

  for (let i = 1; i <= JOB_COUNT; i++) {
    await queue.add('demo-send', {}, { jobId: `demo-${i}` });
  }

  // Wait for all JOB_COUNT jobs to actually be processed. Using the
  // 'drained' event here is unreliable: BullMQ's rate limiter holds jobs in
  // a "delayed-by-limiter" internal state rather than "waiting", so the
  // queue can look drained after only the first job or two even though
  // limiter-delayed jobs are still pending.
  await new Promise<void>((resolve) => {
    const interval = setInterval(() => {
      if (timestamps.length >= JOB_COUNT) {
        clearInterval(interval);
        resolve();
      }
    }, 50);
  });

  await worker.close();
  await queue.obliterate({ force: true });

  console.log(
    `\n  Notice the ~${MIN_DELAY_MS}ms gaps above even though all ${JOB_COUNT} jobs were enqueued in a tight loop -`
  );
  console.log('  that spacing is the shared, Redis-backed BullMQ limiter, not an in-memory sleep.\n');
}

async function main() {
  await demoHourlyCap();
  await demoMinDelay();
  process.exit(0);
}

main().catch((err) => {
  console.error('Demo failed - is Redis running? (docker compose up -d redis)\n', err);
  process.exit(1);
});
