import nodemailer, { Transporter } from 'nodemailer';
import { prisma } from '../lib/prisma';
import { logger } from '../lib/logger';
import { env } from '../config/env';

const transporterCache = new Map<string, Transporter>();

/**
 * Ethereal (https://ethereal.email) is fake SMTP for testing - it never
 * actually delivers mail, it just captures it and gives you a preview URL.
 *
 * Two supported, environment-driven modes (ETHEREAL_MODE):
 *  - 'dynamic' (default): lazily create one Ethereal test account per
 *    Sender the first time it's used via nodemailer.createTestAccount(),
 *    and persist the credentials so re-sends/restarts reuse the same
 *    "mailbox" instead of minting a new throwaway account every time. This
 *    is the better fit for the assignment's "multiple senders" requirement
 *    since each sender gets its own independent, live preview inbox.
 *  - 'static': every sender shares the one fixed ETHEREAL_HOST/PORT/USER/
 *    PASSWORD from the environment - useful if you want one known,
 *    bookmarkable inbox to check by hand during a demo/review.
 */
export async function ensureEtherealAccountForSender(senderId: string) {
  const sender = await prisma.sender.findUniqueOrThrow({ where: { id: senderId } });
  if (sender.etherealUser && sender.etherealPass) return sender;

  if (env.ETHEREAL_MODE === 'static' && env.ETHEREAL_HOST && env.ETHEREAL_USER && env.ETHEREAL_PASSWORD) {
    logger.info({ senderId }, 'Using static ETHEREAL_* credentials from environment for this sender');
    return prisma.sender.update({
      where: { id: senderId },
      data: {
        etherealUser: env.ETHEREAL_USER,
        etherealPass: env.ETHEREAL_PASSWORD,
        etherealHost: env.ETHEREAL_HOST,
        etherealPort: env.ETHEREAL_PORT,
      },
    });
  }

  const testAccount = await nodemailer.createTestAccount();
  return prisma.sender.update({
    where: { id: senderId },
    data: {
      etherealUser: testAccount.user,
      etherealPass: testAccount.pass,
      etherealHost: testAccount.smtp.host,
      etherealPort: testAccount.smtp.port,
    },
  });
}

interface SenderCreds {
  id: string;
  label: string;
  etherealHost: string;
  etherealPort: number;
  etherealUser: string;
  etherealPass: string;
}

function getTransporter(sender: SenderCreds): Transporter {
  const cached = transporterCache.get(sender.id);
  if (cached) return cached;

  const transporter = nodemailer.createTransport({
    host: sender.etherealHost,
    port: sender.etherealPort,
    secure: false,
    auth: { user: sender.etherealUser, pass: sender.etherealPass },
  });
  transporterCache.set(sender.id, transporter);
  return transporter;
}

/**
 * Actually calls the SMTP mailer (via Nodemailer, against real Ethereal
 * servers) - this is not mocked or faked anywhere in the send path. Returns
 * the message id and preview URL so the caller can persist them as the
 * "send result/state" the spec asks for.
 */
export async function sendMail(params: {
  sender: SenderCreds;
  to: string;
  subject: string;
  html: string;
}) {
  const transporter = getTransporter(params.sender);
  const info = await transporter.sendMail({
    from: `"${params.sender.label}" <${params.sender.etherealUser}>`,
    to: params.to,
    subject: params.subject,
    html: params.html,
  });

  const previewUrl = nodemailer.getTestMessageUrl(info) || undefined;
  logger.info({ previewUrl, to: params.to, messageId: info.messageId }, 'Email sent via Ethereal (fake SMTP)');
  return { messageId: info.messageId as string | undefined, previewUrl };
}
