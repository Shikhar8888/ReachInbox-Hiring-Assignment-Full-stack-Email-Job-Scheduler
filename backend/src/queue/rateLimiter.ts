import { redis } from '../lib/redis';

/**
 * Per-sender, per-hour-window counter backed by Redis (not in-memory), so it
 * stays correct across multiple worker processes/instances sharing the same
 * Redis. Keyed by `hour_window + senderId` as suggested in the spec.
 */
export function getHourBucket(date: Date): number {
  return Math.floor(date.getTime() / (60 * 60 * 1000));
}

function hourWindowKey(senderId: string, hourBucket: number): string {
  return `ratelimit:sender:${senderId}:${hourBucket}`;
}

export interface RateLimitResult {
  allowed: boolean;
  nextWindowStart: Date;
}

export async function tryConsumeHourlySlot(
  senderId: string,
  limit: number,
  now: Date = new Date()
): Promise<RateLimitResult> {
  const hourBucket = getHourBucket(now);
  const key = hourWindowKey(senderId, hourBucket);

  // INCR is atomic in Redis, so concurrent workers checking the same sender
  // in the same hour never race each other.
  const count = await redis.incr(key);
  if (count === 1) {
    // First increment in this window sets the expiry (window length + buffer)
    // so the key self-cleans and we never accumulate stale counters.
    await redis.expire(key, 3600 + 60);
  }

  if (count <= limit) {
    return { allowed: true, nextWindowStart: now };
  }

  const nextWindowStart = new Date((hourBucket + 1) * 60 * 60 * 1000);
  return { allowed: false, nextWindowStart };
}
