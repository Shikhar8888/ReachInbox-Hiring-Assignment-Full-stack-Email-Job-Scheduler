import { useState, useRef, useEffect } from 'react';
import { ChevronDown } from 'lucide-react';
import { User } from '../lib/types';
import { initialsOf } from '../lib/format';

interface Props {
  user: User;
  slackConnected: boolean;
  onConnectSlack: () => void;
  onLogout: () => void;
}

/**
 * The avatar + name + chevron block in the sidebar. The chevron in the
 * Figma implies a dropdown - that's where Slack connect and logout live,
 * since the design itself has no dedicated header bar for them.
 */
export function UserMenu({ user, slackConnected, onConnectSlack, onLogout }: Props) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, []);

  return (
    <div ref={ref} className="relative mb-4">
      <button
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left hover:bg-gray-50"
      >
        {user.avatarUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={user.avatarUrl} alt={user.name} className="h-9 w-9 rounded-full object-cover" />
        ) : (
          <div className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-100 text-sm font-semibold text-emerald-700">
            {initialsOf(user.name)}
          </div>
        )}
        <div className="min-w-0 flex-1 leading-tight">
          <p className="truncate text-sm font-semibold text-gray-900">{user.name}</p>
          <p className="truncate text-xs text-gray-500">{user.email}</p>
        </div>
        <ChevronDown size={16} className="shrink-0 text-gray-400" />
      </button>

      {open && (
        <div className="absolute left-0 right-0 top-full z-10 mt-1 rounded-lg border border-gray-200 bg-white py-1 shadow-lg">
          <button
            onClick={() => {
              setOpen(false);
              onConnectSlack();
            }}
            disabled={slackConnected}
            className="flex w-full items-center justify-between px-3 py-2 text-left text-sm text-gray-700 hover:bg-gray-50 disabled:cursor-default disabled:text-emerald-600"
          >
            {slackConnected ? 'Slack connected' : 'Connect Slack'}
            {slackConnected && <span>✓</span>}
          </button>
          <button
            onClick={() => {
              setOpen(false);
              onLogout();
            }}
            className="flex w-full px-3 py-2 text-left text-sm text-gray-700 hover:bg-gray-50"
          >
            Logout
          </button>
        </div>
      )}
    </div>
  );
}
