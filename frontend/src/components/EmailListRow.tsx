import { Star } from 'lucide-react';
import { EmailJob } from '../lib/types';
import { StatusPill } from './StatusPill';
import { toPreviewText } from '../lib/format';

interface Props {
  job: EmailJob;
  starred: boolean;
  onToggleStar: () => void;
  onOpen: () => void;
}

export function EmailListRow({ job, starred, onToggleStar, onOpen }: Props) {
  return (
    <div
      onClick={onOpen}
      className="flex cursor-pointer items-center gap-3 border-b border-gray-100 px-4 py-3 text-sm hover:bg-gray-50"
    >
      <span className="w-44 shrink-0 truncate font-medium text-gray-900">To: {job.recipient}</span>
      <span className="shrink-0">
        <StatusPill status={job.status} scheduledAt={job.scheduledAt} />
      </span>
      <span className="min-w-0 flex-1 truncate text-gray-600">
        <span className="font-semibold text-gray-900">{job.subject}</span>
        {' - '}
        {toPreviewText(job.body)}
      </span>
      <button
        onClick={(e) => {
          e.stopPropagation();
          onToggleStar();
        }}
        className="shrink-0 text-gray-300 hover:text-amber-400"
        aria-label="Toggle star"
      >
        <Star size={16} fill={starred ? 'currentColor' : 'none'} className={starred ? 'text-amber-400' : ''} />
      </button>
    </div>
  );
}
