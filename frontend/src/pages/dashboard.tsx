import { useEffect, useState, useCallback } from 'react';
import { useRouter } from 'next/router';
import { api } from '../lib/api';
import { User, Counts, EmailJob } from '../lib/types';
import { Sidebar, ActiveView } from '../components/Sidebar';
import { EmailList } from '../components/EmailList';
import { EmailDetail } from '../components/EmailDetail';
import { ComposeView } from '../components/ComposeView';

type Panel = { type: 'list' } | { type: 'detail'; job: EmailJob } | { type: 'compose' };

export default function Dashboard() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [activeView, setActiveView] = useState<ActiveView>('scheduled');
  const [panel, setPanel] = useState<Panel>({ type: 'list' });
  const [counts, setCounts] = useState<Counts>({ scheduled: 0, sent: 0 });
  const [slackConnected, setSlackConnected] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    api.me().then(setUser).catch(() => router.replace('/login'));
    api
      .slackStatus()
      .then((s) => setSlackConnected(s.connected))
      .catch(() => setSlackConnected(false));
  }, [router]);

  const refreshCounts = useCallback(() => {
    api.counts().then(setCounts).catch(() => {});
  }, []);

  useEffect(() => {
    if (user) refreshCounts();
  }, [user, refreshKey, refreshCounts]);

  function bumpRefresh() {
    setRefreshKey((k) => k + 1);
  }

  if (!user) return null;

  return (
    <div className="flex h-screen bg-gray-50">
      <Sidebar
        user={user}
        counts={counts}
        active={activeView}
        onSelect={(v) => {
          setActiveView(v);
          setPanel({ type: 'list' });
        }}
        onCompose={() => setPanel({ type: 'compose' })}
        slackConnected={slackConnected}
        onConnectSlack={() => {
          window.location.href = api.slackConnectUrl();
        }}
        onLogout={async () => {
          await api.logout();
          router.replace('/login');
        }}
      />

      <main className="min-w-0 flex-1 bg-white">
        {panel.type === 'compose' && (
          <ComposeView
            onBack={() => setPanel({ type: 'list' })}
            onScheduled={() => {
              bumpRefresh();
              setActiveView('scheduled');
            }}
          />
        )}

        {panel.type === 'detail' && (
          <EmailDetail
            job={panel.job}
            user={user}
            onBack={() => setPanel({ type: 'list' })}
            onCancelled={() => {
              bumpRefresh();
              setPanel({ type: 'list' });
            }}
          />
        )}

        {panel.type === 'list' && (
          <EmailList
            mode={activeView}
            refreshKey={refreshKey}
            onRefresh={bumpRefresh}
            onOpenJob={(job) => setPanel({ type: 'detail', job })}
          />
        )}
      </main>
    </div>
  );
}
