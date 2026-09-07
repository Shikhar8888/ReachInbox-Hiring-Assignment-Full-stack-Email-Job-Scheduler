import IORedis from 'ioredis';
import { env } from '../config/env';

// maxRetriesPerRequest: null is required by BullMQ's blocking connections.
export const redisConnection = new IORedis(env.REDIS_URL, {
  maxRetriesPerRequest: null,
});

// Same connection reused for our own rate-limit counters (see queue/rateLimiter.ts).
export const redis = redisConnection;
