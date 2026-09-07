import { useState } from 'react';
import { ArrowLeft, Star, Archive, Trash2 } from 'lucide-react';
import { EmailJob, User } from '../lib/types';
import { StatusPill } from './StatusPill';
import { Modal } from './Modal';
import { Button } from './Button';
import { formatFullDate, initialsOf } from '../lib/format';
import { api } from '../lib/api';

interface Props {
  job: EmailJob;
  user: User;
  onBack: () => void;
  onCancelled: () => void;
}

const CANCELLABLE: EmailJob['status'][] = ['SCHEDULED', 'RATE_LIMITED_DELAYED', 'SENDING'];

export function EmailDetail({ job, user, onBack, onCancelled }: Props) {
  const [starred, setStarred] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fromLabel = job.senderLabel ?? user.name;
  const fromEmail = job.senderEmail ?? user.email;
  const canCancel = CANCELLABLE.includes(job.status);

  async function confirmCancel() {
    setError(null);
    setCancelling(true);
    try {
      await api.cancel(job.id);
      setConfirmOpen(false);
      onCancelled();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not cancel this email');
    } finally {
      setCancelling(false);
    }
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-gray-100 px-4 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <button onClick={onBack} className="text-gray-400 hover:text-gray-700" aria-label="Back">
            <ArrowLeft size={18} />
          </button>
          <h2 className="truncate text-base font-semibold text-gray-900">
            {job.subject} <span className="font-normal text-gray-400">| #{job.id.slice(0, 8).toUpperCase()}</span>
          </h2>
        </div>
        <div className="flex shrink-0 items-center gap-3 text-gray-400">
          <button onClick={() => setStarred((v) => !v)} aria-label="Star">
            <Star size={16} fill={starred ? 'currentColor' : 'none'} className={starred ? 'text-amber-400' : 'hover:text-gray-600'} />
          </button>
          <button aria-label="Archive" title="Not implemented in this demo" className="hover:text-gray-600">
            <Archive size={16} />
          </button>
          <button
            onClick={() => setConfirmOpen(true)}
            disabled={!canCancel}
            title={canCancel ? 'Cancel this scheduled email' : 'Already final - cannot be cancelled'}
            aria-label="Cancel"
            className="hover:text-red-500 disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:text-gray-400"
          >
            <Trash2 size={16} />
          </button>
          {user.avatarUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={user.avatarUrl} alt={user.name} className="h-7 w-7 rounded-full object-cover" />
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-6 py-5">
        <div className="mb-4 flex items-start justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-500 text-sm font-semibold text-white">
              {initialsOf(fromLabel)}
            </div>
            <div className="text-sm leading-tight">
              <p className="font-medium text-gray-900">
                {fromLabel} <span className="font-normal text-gray-400">&lt;{fromEmail}&gt;</span>
              </p>
              <p className="text-gray-400">to {job.recipient}</p>
            </div>
          </div>
          <div className="flex items-center gap-2 text-xs text-gray-400">
            <StatusPill status={job.status} scheduledAt={job.scheduledAt} />
            <span>{formatFullDate(job.sentAt ?? job.scheduledAt)}</span>
          </div>
        </div>

        {job.previewUrl && (
          <a
            href={job.previewUrl}
            target="_blank"
            rel="noreferrer"
            className="mb-4 inline-block text-xs font-medium text-emerald-600 hover:text-emerald-700 hover:underline"
          >
            View this send in Ethereal &rarr;
          </a>
        )}

        <div className="prose prose-sm max-w-none text-gray-800" dangerouslySetInnerHTML={{ __html: job.body }} />
      </div>

      <Modal open={confirmOpen} onClose={() => setConfirmOpen(false)} title="Cancel this email?">
        <p className="mb-4 text-sm text-gray-600">
          This will stop &quot;{job.subject}&quot; to {job.recipient} from being sent. This can&apos;t be undone.
        </p>
        {error && <p className="mb-3 text-sm text-red-600">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setConfirmOpen(false)}>
            Keep it
          </Button>
          <Button variant="danger" onClick={confirmCancel} disabled={cancelling}>
            {cancelling ? 'Cancelling...' : 'Cancel email'}
          </Button>
        </div>
      </Modal>
    </div>
  );
}
