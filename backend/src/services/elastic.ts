import { Client } from '@elastic/elasticsearch';
import { env } from '../config/env';
import { logger } from '../lib/logger';

export const esClient = new Client({ node: env.ELASTICSEARCH_URL });

export const EMAIL_INDEX = 'emails';

export async function ensureEmailIndex() {
  const exists = await esClient.indices.exists({ index: EMAIL_INDEX });
  if (!exists) {
    await esClient.indices.create({
      index: EMAIL_INDEX,
      mappings: {
        properties: {
          userId: { type: 'keyword' },
          recipient: { type: 'text' },
          subject: { type: 'text' },
          body: { type: 'text' },
          status: { type: 'keyword' },
          senderLabel: { type: 'text' },
          senderEmail: { type: 'keyword' },
          scheduledAt: { type: 'date' },
          sentAt: { type: 'date' },
        },
      },
    });
    logger.info('Created Elasticsearch "emails" index');
  }
}

interface IndexableEmail {
  id: string;
  userId: string;
  recipient: string;
  subject: string;
  body: string;
  status: string;
  senderLabel?: string;
  senderEmail?: string;
  scheduledAt: Date | string;
  sentAt?: Date | string | null;
}

/**
 * Indexing is best-effort: a search-index failure should never take down
 * the send pipeline itself, so failures here are logged, not thrown - the
 * DB write (the actual source of truth for status) already happened before
 * this is called.
 */
export async function indexEmail(job: IndexableEmail) {
  try {
    await esClient.index({
      index: EMAIL_INDEX,
      id: job.id,
      document: {
        userId: job.userId,
        recipient: job.recipient,
        subject: job.subject,
        body: job.body,
        status: job.status,
        senderLabel: job.senderLabel ?? null,
        senderEmail: job.senderEmail ?? null,
        scheduledAt: job.scheduledAt,
        sentAt: job.sentAt ?? null,
      },
    });
  } catch (err) {
    logger.warn({ err, jobId: job.id }, 'Elasticsearch indexing failed (non-fatal)');
  }
}

/**
 * Full-text search across recipient, subject, body, and sender identity,
 * scoped to the requesting user. Used by GET /api/emails/search, which the
 * frontend's search bar calls directly - this is a real Elasticsearch
 * query, not a Postgres LIKE dressed up as one.
 */
export async function searchEmails(userId: string, query: string) {
  const result = await esClient.search({
    index: EMAIL_INDEX,
    query: {
      bool: {
        filter: [{ term: { userId } }],
        should: query
          ? [
              { match: { subject: query } },
              { match: { body: query } },
              { match: { recipient: query } },
              { match: { senderLabel: query } },
              { match: { senderEmail: query } },
            ]
          : [],
        minimum_should_match: query ? 1 : 0,
      },
    },
    size: 100,
  });
  return result.hits.hits.map((h) => h._source);
}
