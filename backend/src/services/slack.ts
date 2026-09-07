import axios from 'axios';
import { prisma } from '../lib/prisma';
import { redis } from '../lib/redis';
import { env } from '../config/env';
import { logger } from '../lib/logger';
import { getHourBucket } from '../queue/rateLimiter';

export function buildSlackAuthorizeUrl(state: string): string {
  const params = new URLSearchParams({
    client_id: env.SLACK_CLIENT_ID,
    scope: 'incoming-webhook,chat:write',
    redirect_uri: env.SLACK_REDIRECT_URI,
    state,
  });
  return `https://slack.com/oauth/v2/authorize?${params.toString()}`;
}

export async function exchangeSlackCode(code: string) {
  const resp = await axios.post('https://slack.com/api/oauth.v2.access', null, {
    params: {
      client_id: env.SLACK_CLIENT_ID,
      client_secret: env.SLACK_CLIENT_SECRET,
      code,
      redirect_uri: env.SLACK_REDIRECT_URI,
    },
  });
  if (!resp.data.ok) {
    throw new Error(`Slack OAuth exchange failed: ${resp.data.error}`);
  }
  return resp.data as {
    access_token: string;
    team: { name: string };
    incoming_webhook: { url: string; channel: string };
  };
}

/**
 * Atomic "only the first caller wins" claim, scoped to one sender + one hour
 * window, so a burst of jobs all hitting the rate limit in the same hour
 * triggers exactly one Slack message rather than one per rate-limited email.
 *
 * `SET key val NX EX ttl` is a single atomic Redis command: if two workers
 * (or two concurrent jobs in the same worker) call this for the same
 * sender+hour at the same instant, Redis guarantees only one of them gets
 * back `'OK'` - the other gets `null` and must not notify.
 */
async function claimSlackNotificationSlot(senderId: string, now: Date): Promise<boolean> {
  const hourBucket = getHourBucket(now);
  const key = `slack-rate-limit-notified:${senderId}:${hourBucket}`;
  const result = await redis.set(key, '1', 'EX', 3600 + 60, 'NX');
  return result === 'OK';
}

/**
 * Fires a real Slack message the moment an hourly rate limit is hit for a
 * sender - but only once per sender+hour (see claimSlackNotificationSlot).
 * If the user hasn't connected Slack yet, this is a silent no-op (no crash).
 * Because the integration is looked up from the DB on every call rather
 * than cached at process start, connecting Slack later "just works" without
 * a redeploy or restart.
 */
export async function notifySlackRateLimitHit(userId: string, senderId: string, senderLabel: string, now: Date = new Date()) {
  const integration = await prisma.slackIntegration.findUnique({ where: { userId } });
  if (!integration) {
    logger.info({ userId }, 'No Slack integration connected yet - skipping notification');
    return;
  }

  const shouldNotify = await claimSlackNotificationSlot(senderId, now);
  if (!shouldNotify) {
    logger.debug({ senderId }, 'Slack rate-limit notification already sent for this sender/hour - skipping');
    return;
  }

  try {
    await axios.post(integration.incomingWebhookUrl, {
      text: `:rotating_light: Hourly send limit reached for sender *${senderLabel}*. Remaining emails in this batch have been rescheduled into the next available hour window.`,
    });
  } catch (err) {
    logger.error({ err, userId }, 'Failed to deliver Slack rate-limit notification');
  }
}
