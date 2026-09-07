import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import pinoHttp from 'pino-http';
import { createBullBoard } from '@bull-board/api';
import { BullMQAdapter } from '@bull-board/api/bullMQAdapter';
import { ExpressAdapter } from '@bull-board/express';
import { logger } from './lib/logger';
import { env } from './config/env';
import { authRouter } from './routes/auth';
import { emailsRouter } from './routes/emails';
import { slackRouter } from './routes/slack';
import { healthRouter } from './routes/health';
import { requireAuth } from './middleware/requireAuth';
import { errorHandler } from './middleware/errorHandler';
import { emailQueue } from './queue/emailQueue';

export function createApp() {
  const app = express();

  app.use(cors({ origin: env.FRONTEND_URL, credentials: true }));
  app.use(cookieParser());
  app.use(express.json({ limit: '2mb' }));
  app.use(pinoHttp({ logger }));

  app.use('/api/auth', authRouter);
  app.use('/api/emails', emailsRouter);
  app.use('/api/slack', slackRouter);
  app.use('/api/health', healthRouter);

  // Live BullMQ dashboard (real-time queue visibility, per the spec's
  // "Core Scheduler Behavior" requirement) at /admin/queues. Gated behind
  // the same session cookie as the rest of the API - visiting it requires
  // an active logged-in session, not a separate admin credential, since the
  // assignment doesn't call for a distinct admin role.
  const serverAdapter = new ExpressAdapter();
  serverAdapter.setBasePath('/admin/queues');
  createBullBoard({
    queues: [new BullMQAdapter(emailQueue)],
    serverAdapter,
  });
  app.use('/admin/queues', requireAuth, serverAdapter.getRouter());

  // 404 for anything under /api that didn't match a route above.
  app.use('/api', (req, res) => {
    res.status(404).json({ error: `No such endpoint: ${req.method} ${req.originalUrl}` });
  });

  // Centralized error handler - must be registered last. Every async route
  // handler is wrapped in asyncHandler() so thrown/rejected errors reach
  // this instead of hanging the request or crashing the process.
  app.use(errorHandler);

  return app;
}
