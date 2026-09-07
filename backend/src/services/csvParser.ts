import { parse } from 'csv-parse/sync';

export const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
const EMAIL_SCAN_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;

export function isValidEmail(value: string): boolean {
  return EMAIL_REGEX.test(value.trim());
}

export interface ParseResult {
  emails: string[];
  scannedRows: number;
}

/**
 * Accepts either a proper CSV (any column layout - we just scan every cell)
 * or a plain .txt file with one address per line / free-form text, and
 * returns the deduplicated, lowercased set of valid-looking email addresses.
 * Does not trust the raw upload: anything that isn't email-shaped is simply
 * not extracted, rather than passed through.
 */
export function extractEmailsFromBuffer(buffer: Buffer, filename: string): ParseResult {
  const text = buffer.toString('utf-8');
  const emails = new Set<string>();

  if (filename.toLowerCase().endsWith('.csv')) {
    try {
      const records: string[][] = parse(text, { skip_empty_lines: true, relax_column_count: true });
      for (const row of records) {
        for (const cell of row) {
          const matches = cell.match(EMAIL_SCAN_REGEX);
          matches?.forEach((m) => emails.add(m.toLowerCase()));
        }
      }
      if (emails.size > 0) {
        return { emails: Array.from(emails), scannedRows: records.length };
      }
    } catch {
      // Malformed CSV - fall through to raw regex extraction below.
    }
  }

  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const matches = text.match(EMAIL_SCAN_REGEX);
  matches?.forEach((m) => emails.add(m.toLowerCase()));
  return { emails: Array.from(emails), scannedRows: lines.length };
}
