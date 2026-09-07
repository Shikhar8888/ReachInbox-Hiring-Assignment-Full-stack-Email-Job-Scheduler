import { Clock, Send, XCircle, AlertTriangle } from 'lucide-react';
import { EmailStatus } from '../lib/types';
import { formatPillTime } from '../lib/format';

interface Props {
  status: EmailStatus;
  scheduledAt: string;
}

const LABELS: Record<EmailStatus, string> = {
  SCHEDULED: 'Scheduled',
  RATE_LIMITED_DELAYED: 'Delayed',
  SENDING: 'Sending',
  SENT: 'Sent',
  FAILED: 'Failed',
  CANCELLED: 'Cancelled',
};

/**
 * Matches the two pill styles from the Figma list rows: an amber
 * clock+time pill for anything still pending, and a flat gray "Sent" pill
 * once it's gone out (red for failed).
 */
export function StatusPill({ status, scheduledAt }: Props) {
  if (status === 'SENT') {
    return (
      <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-gray-100 px-2.5 py-1 text-xs font-medium text-gray-600">
        <Send size={12} />
        Sent
      </span>
    );
  }

  if (status === 'FAILED') {
    return (
      <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-red-50 px-2.5 py-1 text-xs font-medium text-red-600">
        <AlertTriangle size={12} />
        Failed
      </span>
    );
  }

  if (status === 'CANCELLED') {
    return (
      <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-gray-100 px-2.5 py-1 text-xs font-medium text-gray-400">
        <XCircle size={12} />
        Cancelled
      </span>
    );
  }

  // SCHEDULED / RATE_LIMITED_DELAYED / SENDING all read as the amber
  // "pending" pill, distinguished by their label text.
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-700">
      <Clock size={12} />
      {formatPillTime(scheduledAt)}
      {status !== 'SCHEDULED' && <span className="opacity-75">· {LABELS[status]}</span>}
    </span>
  );
}
