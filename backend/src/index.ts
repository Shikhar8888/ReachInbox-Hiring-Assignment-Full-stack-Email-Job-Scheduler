import 'dotenv/config';
import { createApp } from './app';
import { env } from './config/env';
import { logger } from './lib/logger';
import { ensureEmailIndex } from './services/elastic';
import { reconcileScheduledJobsOnBoot } from './queue/reconcile';
// Importing this starts the BullMQ Worker as a side effect. For the scope of
// this assignment the worker runs in-process with the API server; see the
// README for how you'd split it into its own process/container for real
// horizontal scaling.
import './queue/emailWorker';

async function main() {
  await ensureEmailIndex().catch((err) =>
    logger.warn({ err }, 'Elasticsearch index setup failed - search will be degraded until ES is reachable')
  );

  await reconcileScheduledJobsOnBoot();

  const app = createApp();
  app.listen(env.PORT, () => {
    logger.info(`ReachInbox scheduler backend listening on port ${env.PORT}`);
  });
}

main().catch((err) => {
  logger.error({ err }, 'Fatal error during startup');
  process.exit(1);
});
