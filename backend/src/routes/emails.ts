import { Router } from 'express';
import { randomUUID } from 'crypto';
import multer from 'multer';
import { prisma } from '../lib/prisma';
import { requireAuth, AuthedRequest } from '../middleware/requireAuth';
import { asyncHandler } from '../middleware/asyncHandler';
import { HttpError } from '../middleware/errorHandler';
import { extractEmailsFromBuffer, isValidEmail } from '../services/csvParser';
import { enqueueEmailJob } from '../queue/emailQueue';
import { ensureEtherealAccountForSender } from '../services/mailer';
import { searchEmails } from '../services/elastic';

export const emailsRouter = Router();

const MAX_RECIPIENTS_PER_CAMPAIGN = 20_000;
const MAX_SUBJECT_LENGTH = 500;
const MAX_BODY_LENGTH = 200_000;
const MAX_SENDER_LABEL_LENGTH = 100;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024 },
  // Don't trust raw uploads: only accept the two extensions this endpoint
  // actually knows how to parse. Anything else is rejected up front with a
  // clear error rather than silently mis-parsed.
  fileFilter: (_req, file, cb) => {
    const ok = /\.(csv|txt)$/i.test(file.originalname);
    if (!ok) return cb(new Error('Only .csv or .txt files are accepted'));
    cb(null, true);
  },
});

emailsRouter.use(requireAuth);

// Parses an uploaded lead list (CSV or plain text) and returns the detected
// email addresses + count, without scheduling anything yet.
emailsRouter.post(
  '/parse-leads',
  upload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) throw new HttpError(400, 'No file uploaded');

    const { emails, scannedRows } = extractEmailsFromBuffer(req.file.buffer, req.file.originalname);
    if (emails.length === 0) {
      throw new HttpError(400, `No valid email addresses were found in that file (scanned ${scannedRows} row(s)).`);
    }

    res.json({ count: emails.length, emails, scannedRows });
  })
);

// Lists the user's senders for the "From" dropdown. Creates a default
// sender (and its Ethereal test mailbox) on first use so a brand-new user
// isn't blocked from composing.
emailsRouter.get(
  '/senders',
  asyncHandler(async (req: AuthedRequest, res) => {
    const userId = req.userId!;
    let senders = await prisma.sender.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } });
    if (senders.length === 0) {
      const created = await prisma.sender.create({
        data: { userId, label: 'Default Sender', etherealUser: '', etherealPass: '' },
      });
      await ensureEtherealAccountForSender(created.id);
      senders = await prisma.sender.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } });
    }
    res.json(senders.map((s: { id: string; label: string }) => ({ id: s.id, label: s.label })));
  })
);

// Creates an additional sender identity, so a user genuinely has more than
// one to pick from in Compose rather than only ever seeing "Default Sender".
// The Ethereal mailbox for it is created lazily on first send, same as the
// default sender, to avoid an unnecessary account-creation call here.
emailsRouter.post(
  '/senders',
  asyncHandler(async (req: AuthedRequest, res) => {
    const userId = req.userId!;
    const label = String((req.body as { label?: unknown }).label ?? '').trim();

    if (!label) throw new HttpError(400, 'Sender label is required');
    if (label.length > MAX_SENDER_LABEL_LENGTH) {
      throw new HttpError(400, `Sender label must be ${MAX_SENDER_LABEL_LENGTH} characters or fewer`);
    }

    const existing = await prisma.sender.findFirst({ where: { userId, label } });
    if (existing) throw new HttpError(409, 'You already have a sender with that label');

    const sender = await prisma.sender.create({
      data: { userId, label, etherealUser: '', etherealPass: '' },
    });
    res.status(201).json({ id: sender.id, label: sender.label });
  })
);

interface ScheduleBody {
  senderId: string;
  subject: string;
  body: string;
  recipients: string[];
  startTime: string;
  delayBetweenEmailsSec: number;
  hourlyLimit?: number;
  campaignName?: string;
}

// The core "Compose new email" -> schedule action. Fans a single submission
// out into one EmailJob row (and one delayed BullMQ job) per recipient.
emailsRouter.post(
  '/schedule',
  asyncHandler(async (req: AuthedRequest, res) => {
    const userId = req.userId!;
    const {
      senderId,
      subject,
      body,
      recipients,
      startTime,
      delayBetweenEmailsSec,
      hourlyLimit,
      campaignName,
    } = req.body as ScheduleBody;

    // --- Input validation. Never trust what the frontend sends. ---
    if (!senderId || typeof senderId !== 'string') throw new HttpError(400, 'senderId is required');
    if (!subject || typeof subject !== 'string' || !subject.trim()) throw new HttpError(400, 'subject is required');
    if (subject.length > MAX_SUBJECT_LENGTH) throw new HttpError(400, `subject must be ${MAX_SUBJECT_LENGTH} characters or fewer`);
    if (!body || typeof body !== 'string' || !body.trim()) throw new HttpError(400, 'body is required');
    if (body.length > MAX_BODY_LENGTH) throw new HttpError(400, `body must be ${MAX_BODY_LENGTH} characters or fewer`);
    if (!Array.isArray(recipients) || recipients.length === 0) throw new HttpError(400, 'At least one recipient is required');
    if (recipients.length > MAX_RECIPIENTS_PER_CAMPAIGN) {
      throw new HttpError(400, `A single campaign supports at most ${MAX_RECIPIENTS_PER_CAMPAIGN} recipients`);
    }
    if (!startTime || Number.isNaN(new Date(startTime).getTime())) {
      throw new HttpError(400, 'startTime must be a valid date/time');
    }

    const dedupedRecipients = Array.from(new Set(recipients.map((r) => String(r).trim().toLowerCase())));
    const invalidRecipients = dedupedRecipients.filter((r) => !isValidEmail(r));
    if (invalidRecipients.length > 0) {
      throw new HttpError(
        400,
        `${invalidRecipients.length} recipient(s) are not valid email addresses: ${invalidRecipients.slice(0, 5).join(', ')}${
          invalidRecipients.length > 5 ? ', ...' : ''
        }`
      );
    }

    const delaySec = Number(delayBetweenEmailsSec ?? 2);
    if (!Number.isFinite(delaySec) || delaySec < 0) throw new HttpError(400, 'delayBetweenEmailsSec must be a non-negative number');

    let hourlyLimitValue: number | null = null;
    if (hourlyLimit !== undefined && hourlyLimit !== null) {
      const n = Number(hourlyLimit);
      if (!Number.isFinite(n) || n <= 0) throw new HttpError(400, 'hourlyLimit must be a positive number');
      hourlyLimitValue = n;
    }

    const sender = await prisma.sender.findFirst({ where: { id: senderId, userId } });
    if (!sender) throw new HttpError(404, 'Sender not found');

    await ensureEtherealAccountForSender(senderId);

    const campaign = await prisma.campaign.create({
      data: {
        userId,
        senderId,
        name: campaignName || subject,
        subject,
        body,
        startTime: new Date(startTime),
        delayBetweenEmailsSec: delaySec,
        hourlyLimit: hourlyLimitValue,
      },
    });

    const baseTime = new Date(startTime).getTime();
    const delayMs = Math.max(0, delaySec * 1000);

    let created = 0;
    for (let i = 0; i < dedupedRecipients.length; i++) {
      const scheduledAt = new Date(baseTime + i * delayMs);
      const id = randomUUID();
      await prisma.emailJob.create({
        data: {
          id,
          userId,
          campaignId: campaign.id,
          senderId,
          recipient: dedupedRecipients[i],
          subject,
          body,
          scheduledAt,
          status: 'SCHEDULED',
        },
      });
      await enqueueEmailJob({ emailJobId: id, senderId, scheduledAt });
      created++;
    }

    res.status(201).json({ campaignId: campaign.id, scheduledCount: created });
  })
);

// Powers the sidebar's "Scheduled 12 / Sent 785" counters - cheap COUNT
// queries rather than shipping full row sets just to get a length.
emailsRouter.get(
  '/counts',
  asyncHandler(async (req: AuthedRequest, res) => {
    const userId = req.userId!;
    const [scheduled, sent] = await Promise.all([
      prisma.emailJob.count({ where: { userId, status: { in: ['SCHEDULED', 'RATE_LIMITED_DELAYED', 'SENDING'] } } }),
      prisma.emailJob.count({ where: { userId, status: { in: ['SENT', 'FAILED'] } } }),
    ]);
    res.json({ scheduled, sent });
  })
);

// Shapes a Prisma EmailJob (+ its Sender relation) into the flat JSON the
// dashboard's list and detail views consume.
function toEmailJobJson(job: {
  id: string;
  recipient: string;
  subject: string;
  body: string;
  scheduledAt: Date;
  sentAt: Date | null;
  status: string;
  previewUrl: string | null;
  sender: { label: string; etherealUser: string };
}) {
  return {
    id: job.id,
    recipient: job.recipient,
    subject: job.subject,
    body: job.body,
    scheduledAt: job.scheduledAt,
    sentAt: job.sentAt,
    status: job.status,
    previewUrl: job.previewUrl,
    senderLabel: job.sender.label,
    senderEmail: job.sender.etherealUser,
  };
}

emailsRouter.get(
  '/scheduled',
  asyncHandler(async (req: AuthedRequest, res) => {
    const userId = req.userId!;
    const jobs = await prisma.emailJob.findMany({
      where: { userId, status: { in: ['SCHEDULED', 'RATE_LIMITED_DELAYED', 'SENDING'] } },
      orderBy: { scheduledAt: 'asc' },
      take: 200,
      include: { sender: { select: { label: true, etherealUser: true } } },
    });
    res.json(jobs.map(toEmailJobJson));
  })
);

emailsRouter.get(
  '/sent',
  asyncHandler(async (req: AuthedRequest, res) => {
    const userId = req.userId!;
    const jobs = await prisma.emailJob.findMany({
      where: { userId, status: { in: ['SENT', 'FAILED'] } },
      orderBy: { sentAt: 'desc' },
      take: 200,
      include: { sender: { select: { label: true, etherealUser: true } } },
    });
    res.json(jobs.map(toEmailJobJson));
  })
);

// Cancels a still-pending email (the trash icon in the detail view).
//
// This is an atomic compare-and-set, same as the worker's claim
// (emailWorker.ts) - not a "read status, check in JS, then write" - so a
// cancel request racing the worker's own claim for the same row can't leave
// things inconsistent. Only SCHEDULED/RATE_LIMITED_DELAYED are cancellable:
// once the worker has atomically claimed a row into SENDING, this update's
// WHERE clause simply won't match it (count: 0), and the user gets a clear
// "already being sent" error instead of a misleading "Cancelled" label on
// an email that goes out anyway.
emailsRouter.delete(
  '/:id',
  asyncHandler(async (req: AuthedRequest, res) => {
    const userId = req.userId!;
    const { id } = req.params;

    const result = await prisma.emailJob.updateMany({
      where: { id, userId, status: { in: ['SCHEDULED', 'RATE_LIMITED_DELAYED'] } },
      data: { status: 'CANCELLED' },
    });

    if (result.count === 1) return res.json({ ok: true });

    // Nothing matched - figure out why, for a useful error message.
    const job = await prisma.emailJob.findFirst({ where: { id, userId } });
    if (!job) throw new HttpError(404, 'Email not found');
    throw new HttpError(400, `Cannot cancel an email that is already ${job.status.toLowerCase()}`);
  })
);

emailsRouter.get(
  '/search',
  asyncHandler(async (req: AuthedRequest, res) => {
    const userId = req.userId!;
    const q = (req.query.q as string) || '';
    try {
      const hits = await searchEmails(userId, q);
      res.json(hits);
    } catch {
      res.status(503).json({ error: 'Search is temporarily unavailable' });
    }
  })
);
