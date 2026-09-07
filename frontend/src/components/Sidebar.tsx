import { Clock, Send } from 'lucide-react';
import { User, Counts } from '../lib/types';
import { UserMenu } from './UserMenu';

export type ActiveView = 'scheduled' | 'sent';

interface Props {
  user: User;
  counts: Counts;
  active: ActiveView;
  onSelect: (view: ActiveView) => void;
  onCompose: () => void;
  slackConnected: boolean;
  onConnectSlack: () => void;
  onLogout: () => void;
}

export function Sidebar({ user, counts, active, onSelect, onCompose, slackConnected, onConnectSlack, onLogout }: Props) {
  return (
    <aside className="flex h-full w-64 shrink-0 flex-col border-r border-gray-200 bg-white px-4 py-5">
      <div className="mb-6 px-2 text-2xl font-black tracking-tighter text-gray-900">ONB</div>

      <UserMenu user={user} slackConnected={slackConnected} onConnectSlack={onConnectSlack} onLogout={onLogout} />

      <button
        onClick={onCompose}
        className="mb-6 w-full rounded-full border border-emerald-500 py-2 text-sm font-semibold text-emerald-600 transition hover:bg-emerald-50"
      >
        Compose
      </button>

      <p className="mb-2 px-2 text-xs font-semibold uppercase tracking-wide text-gray-400">Core</p>

      <nav className="space-y-1">
        <button
          onClick={() => onSelect('scheduled')}
          className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-sm font-medium transition ${
            active === 'scheduled' ? 'bg-emerald-50 text-emerald-700' : 'text-gray-600 hover:bg-gray-50'
          }`}
        >
          <span className="flex items-center gap-2">
            <Clock size={16} />
            Scheduled
          </span>
          <span className={active === 'scheduled' ? 'text-emerald-700' : 'text-gray-400'}>{counts.scheduled}</span>
        </button>

        <button
          onClick={() => onSelect('sent')}
          className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-sm font-medium transition ${
            active === 'sent' ? 'bg-emerald-50 text-emerald-700' : 'text-gray-600 hover:bg-gray-50'
          }`}
        >
          <span className="flex items-center gap-2">
            <Send size={16} />
            Sent
          </span>
          <span className={active === 'sent' ? 'text-emerald-700' : 'text-gray-400'}>{counts.sent}</span>
        </button>
      </nav>
    </aside>
  );
}
