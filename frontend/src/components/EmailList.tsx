import { useState, useEffect, useCallback } from 'react';
import { Search, Filter, RefreshCw } from 'lucide-react';
import { EmailJob } from '../lib/types';
import { EmailListRow } from './EmailListRow';
import { EmptyState } from './EmptyState';
import { LoadingSpinner } from './LoadingSpinner';
import { api } from '../lib/api';

interface Props {
  mode: 'scheduled' | 'sent';
  refreshKey: number;
  onRefresh: () => void;
  onOpenJob: (job: EmailJob) => void;
}

export function EmailList({ mode, refreshKey, onRefresh, onOpenJob }: Props) {
  const [jobs, setJobs] = useState<EmailJob[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [starred, setStarred] = useState<Set<string>>(new Set());

  const load = useCallback(() => {
    setLoading(true);
    setLoadError(null);
    const fetcher = mode === 'scheduled' ? api.scheduled() : api.sent();
    fetcher
      .then(setJobs)
      .catch((err) => {
        setJobs([]);
        setLoadError(err instanceof Error ? err.message : 'Could not load emails. Please try again.');
      })
      .finally(() => setLoading(false));
  }, [mode]);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  async function handleSearch(q: string) {
    setQuery(q);
    setSearchError(null);
    if (!q.trim()) {
      load();
      return;
    }
    setLoading(true);
    try {
      const results = await api.search(q);
      const pendingStatuses = ['SCHEDULED', 'RATE_LIMITED_DELAYED', 'SENDING'];
      const terminalStatuses = ['SENT', 'FAILED'];
      setJobs(results.filter((r) => (mode === 'scheduled' ? pendingStatuses : terminalStatuses).includes(r.status)));
    } catch (err) {
      // Elasticsearch unreachable - show it rather than fail silently, but
      // keep the last good list on screen instead of clearing it.
      setSearchError(err instanceof Error ? err.message : 'Search is temporarily unavailable.');
    } finally {
      setLoading(false);
    }
  }

  function toggleStar(id: string) {
    setStarred((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 border-b border-gray-100 px-4 py-3">
        <div className="relative flex-1">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            value={query}
            onChange={(e) => handleSearch(e.target.value)}
            placeholder="Search"
            className="w-full rounded-lg bg-gray-100 py-2 pl-9 pr-3 text-sm text-gray-700 placeholder:text-gray-400 focus:outline-none focus:ring-1 focus:ring-emerald-400"
          />
        </div>
        <button
          className="rounded-lg p-2 text-gray-400 hover:bg-gray-100"
          title="Filters are not implemented in this build"
          aria-label="Filter"
        >
          <Filter size={16} />
        </button>
        <button
          onClick={() => {
            setQuery('');
            setSearchError(null);
            load();
            onRefresh();
          }}
          className="rounded-lg p-2 text-gray-400 hover:bg-gray-100"
          title="Refresh"
          aria-label="Refresh"
        >
          <RefreshCw size={16} />
        </button>
      </div>

      {searchError && (
        <p className="border-b border-amber-100 bg-amber-50 px-4 py-2 text-xs text-amber-700">{searchError}</p>
      )}

      <div className="flex-1 overflow-y-auto">
        {loading ? (
          <LoadingSpinner label={`Loading ${mode} emails...`} />
        ) : loadError ? (
          <div className="p-4">
            <EmptyState title="Couldn't load emails" description={loadError} />
            <button onClick={load} className="mt-3 text-sm font-medium text-emerald-600 hover:text-emerald-700">
              Try again
            </button>
          </div>
        ) : jobs.length === 0 ? (
          <div className="p-4">
            <EmptyState
              title={mode === 'scheduled' ? 'No scheduled emails yet' : 'No sent emails yet'}
              description={
                mode === 'scheduled'
                  ? 'Compose a new email to get started.'
                  : 'Sent emails will show up here once your scheduler processes them.'
              }
            />
          </div>
        ) : (
          jobs.map((job) => (
            <EmailListRow
              key={job.id}
              job={job}
              starred={starred.has(job.id)}
              onToggleStar={() => toggleStar(job.id)}
              onOpen={() => onOpenJob(job)}
            />
          ))
        )}
      </div>
    </div>
  );
}
