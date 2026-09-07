import { Router } from 'express';
import { OAuth2Client } from 'google-auth-library';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { prisma } from '../lib/prisma';
import { requireAuth, AuthedRequest } from '../middleware/requireAuth';
import { asyncHandler } from '../middleware/asyncHandler';
import { logger } from '../lib/logger';

export const authRouter = Router();

const oauthClient = new OAuth2Client(
  env.GOOGLE_CLIENT_ID,
  env.GOOGLE_CLIENT_SECRET,
  env.GOOGLE_REDIRECT_URI
);

// Step 1: kick off the real Google OAuth consent flow.
authRouter.get('/google', (_req, res) => {
  const url = oauthClient.generateAuthUrl({
    access_type: 'offline',
    scope: ['openid', 'profile', 'email'],
    prompt: 'consent',
  });
  res.redirect(url);
});

// Step 2: Google redirects back here with a code we exchange for tokens,
// verify, and use to upsert the user + issue our own session cookie.
authRouter.get('/google/callback', async (req, res) => {
  const code = req.query.code as string | undefined;
  if (!code) return res.status(400).send('Missing "code" query param');

  try {
    const { tokens } = await oauthClient.getToken(code);
    if (!tokens.id_token) throw new Error('Google did not return an id_token');

    const ticket = await oauthClient.verifyIdToken({
      idToken: tokens.id_token,
      audience: env.GOOGLE_CLIENT_ID,
    });
    const payload = ticket.getPayload();
    if (!payload?.email || !payload.sub) throw new Error('Invalid Google profile payload');

    const user = await prisma.user.upsert({
      where: { googleId: payload.sub },
      update: { name: payload.name ?? '', avatarUrl: payload.picture },
      create: {
        googleId: payload.sub,
        email: payload.email,
        name: payload.name ?? payload.email,
        avatarUrl: payload.picture,
      },
    });

    const token = jwt.sign({ userId: user.id }, env.JWT_SECRET, { expiresIn: '7d' });
    res.cookie('session_token', token, {
      httpOnly: true,
      secure: env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });
    res.redirect(`${env.FRONTEND_URL}/dashboard`);
  } catch (err) {
    logger.error({ err }, 'Google OAuth callback failed');
    res.redirect(`${env.FRONTEND_URL}/login?error=oauth_failed`);
  }
});

authRouter.get(
  '/me',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    const user = await prisma.user.findUnique({ where: { id: req.userId } });
    if (!user) return res.status(404).json({ error: 'User not found' });
    res.json({ id: user.id, name: user.name, email: user.email, avatarUrl: user.avatarUrl });
  })
);

authRouter.post('/logout', (_req, res) => {
  res.clearCookie('session_token');
  res.json({ ok: true });
});
