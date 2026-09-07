import 'dotenv/config';

function required(name: string, fallback?: string): string {
  const val = process.env[name] ?? fallback;
  if (val === undefined) {
    throw new Error(`Missing required env var: ${name}`);
  }
  return val;
}

export const env = {
  NODE_ENV: process.env.NODE_ENV ?? 'development',
  PORT: Number(process.env.PORT ?? 4000),
  FRONTEND_URL: process.env.FRONTEND_URL ?? 'http://localhost:3000',

  DATABASE_URL: required(
    'DATABASE_URL',
    'postgresql://postgres:postgres@localhost:5432/reachinbox'
  ),
  REDIS_URL: process.env.REDIS_URL ?? 'redis://localhost:6379',
  ELASTICSEARCH_URL: process.env.ELASTICSEARCH_URL ?? 'http://localhost:9200',

  JWT_SECRET: required('JWT_SECRET', 'dev-secret-change-me'),

  GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID ?? '',
  GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET ?? '',
  GOOGLE_REDIRECT_URI:
    process.env.GOOGLE_REDIRECT_URI ?? 'http://localhost:4000/api/auth/google/callback',

  SLACK_CLIENT_ID: process.env.SLACK_CLIENT_ID ?? '',
  SLACK_CLIENT_SECRET: process.env.SLACK_CLIENT_SECRET ?? '',
  SLACK_REDIRECT_URI:
    process.env.SLACK_REDIRECT_URI ?? 'http://localhost:4000/api/slack/callback',

  // Throughput / rate limiting - all configurable via env, never hardcoded.
  MAX_EMAILS_PER_HOUR_PER_SENDER: Number(process.env.MAX_EMAILS_PER_HOUR_PER_SENDER ?? 200),
  MIN_DELAY_BETWEEN_EMAILS_MS: Number(process.env.MIN_DELAY_BETWEEN_EMAILS_MS ?? 2000),
  WORKER_CONCURRENCY: Number(process.env.WORKER_CONCURRENCY ?? 5),

  // Ethereal SMTP. Default mode ('dynamic') mints one throwaway Ethereal
  // test account per Sender on first use (see services/mailer.ts) - this is
  // the better fit for "multiple senders" since each gets its own live
  // preview inbox. Setting ETHEREAL_MODE=static and providing all four
  // ETHEREAL_* vars below makes every sender share one fixed, known
  // Ethereal account instead - useful if you want a stable inbox URL to
  // check by hand during a demo rather than a fresh one each first run.
  ETHEREAL_MODE: (process.env.ETHEREAL_MODE ?? 'dynamic') as 'dynamic' | 'static',
  ETHEREAL_HOST: process.env.ETHEREAL_HOST ?? '',
  ETHEREAL_PORT: Number(process.env.ETHEREAL_PORT ?? 587),
  ETHEREAL_USER: process.env.ETHEREAL_USER ?? '',
  ETHEREAL_PASSWORD: process.env.ETHEREAL_PASSWORD ?? '',
};
