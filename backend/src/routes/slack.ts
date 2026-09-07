import { Router } from 'express';
import jwt from 'jsonwebtoken';
import { requireAuth, AuthedRequest } from '../middleware/requireAuth';
import { asyncHandler } from '../middleware/asyncHandler';
import { buildSlackAuthorizeUrl, exchangeSlackCode } from '../services/slack';
import { prisma } from '../lib/prisma';
import { env } from '../config/env';
import { logger } from '../lib/logger';

export const slackRouter = Router();

// We can't rely on cookies surviving Slack's redirect chain in every
// browser, so the logged-in user's id travels in a short-lived signed
// "state" JWT instead - Slack echoes it back to us unmodified in the
// callback, and we verify + trust it there.
function signState(userId: string): string {
  return jwt.sign({ userId }, env.JWT_SECRET, { expiresIn: '10m' });
}
function verifyState(state: string): string {
  const payload = jwt.verify(state, env.JWT_SECRET) as { userId: string };
  return payload.userId;
}

slackRouter.get('/connect', requireAuth, (req: AuthedRequest, res) => {
  res.redirect(buildSlackAuthorizeUrl(signState(req.userId!)));
});

slackRouter.get('/callback', async (req, res) => {
  const { code, state } = req.query as { code?: string; state?: string };
  if (!code || !state) return res.redirect(`${env.FRONTEND_URL}/dashboard?slack=failed`);

  try {
    const userId = verifyState(state);
    const data = await exchangeSlackCode(code);

    await prisma.slackIntegration.upsert({
      where: { userId },
      update: {
        teamName: data.team?.name ?? 'Unknown workspace',
        accessToken: data.access_token,
        incomingWebhookUrl: data.incoming_webhook.url,
        channel: data.incoming_webhook.channel,
      },
      create: {
        userId,
        teamName: data.team?.name ?? 'Unknown workspace',
        accessToken: data.access_token,
        incomingWebhookUrl: data.incoming_webhook.url,
        channel: data.incoming_webhook.channel,
      },
    });

    res.redirect(`${env.FRONTEND_URL}/dashboard?slack=connected`);
  } catch (err) {
    logger.error({ err }, 'Slack OAuth callback failed');
    res.redirect(`${env.FRONTEND_URL}/dashboard?slack=failed`);
  }
});

slackRouter.get(
  '/status',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    const integration = await prisma.slackIntegration.findUnique({ where: { userId: req.userId! } });
    res.json({ connected: !!integration, teamName: integration?.teamName ?? null });
  })
);
