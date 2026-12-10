import { useEffect, useState } from 'react';
import './dash.css';
import { navigate } from '../lib/router';
import { activeSession, dashConfigured, signOut, takeLinkTokens, type Session } from '../lib/dash/auth';
import { loadSession, saveSession } from '../lib/dash/auth';
import { dashConfig } from '../lib/dash/config';
import { useDashData } from './useDashData';
import { SignIn } from './SignIn';
import { Today } from './Today';
import { CallList } from './CallList';
import { LeadView } from './LeadView';
import { Replies } from './Replies';
import { Deals } from './Deals';
import { Sent } from './Sent';

const nav = [
  { path: '/app/today', label: 'Today', view: 'today' },
  { path: '/app/calls', label: 'Calls', view: 'calls' },
  { path: '/app/replies', label: 'Replies', view: 'replies' },
  { path: '/app/deals', label: 'Money', view: 'deals' },
];

export function DashApp({ rest }: { rest: string[] }) {
  const data = useDashData();
  const [session, setSession] = useState<Session | null | 'checking'>('checking');
  const [linkError, setLinkError] = useState<string | null>(null);
  const view = rest[0] ?? 'today';

  useEffect(() => {
    const link = takeLinkTokens();
    if (link.session) saveSession(link.session);
    if (link.error) setLinkError(link.error);
    if (!dashConfigured()) {
      setSession(null);
      return;
    }
    activeSession()
      .then((found) => setSession(found))
      .catch(() => setSession(loadSession()));
  }, []);

  const signedIn = Boolean(session) || !dashConfigured();

  if (session === 'checking') {
    return (
      <div className="dash">
        <div className="dash-shell" style={{ paddingTop: 64 }}>
          <p className="dash-meta">Opening the desk…</p>
        </div>
      </div>
    );
  }

  if (!signedIn) {
    return <SignIn error={linkError} onSignedIn={() => activeSession().then(setSession).catch(() => setSession(loadSession()))} />;
  }

  return (
    <div className="dash">
      <header className="dash-head">
        <div className="dash-head-row">
          <div>
            <div className="dash-brand">{dashConfig.business.name}</div>
            <div className="dash-date">
              {new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}
            </div>
          </div>
          <button className="dash-sync" onClick={() => void data.reload()} disabled={data.loading}>
            {data.loading ? 'Syncing…' : 'Sync'}
          </button>
        </div>
      </header>

      {data.error ? <div className="dash-shell" style={{ paddingBottom: 0 }}><div className="dash-banner bad">{data.error}</div></div> : null}

      {view === 'today' ? <Today data={data} /> : null}
      {view === 'calls' ? <CallList data={data} /> : null}
      {view === 'lead' ? <LeadView id={decodeURIComponent(rest[1] ?? '')} data={data} /> : null}
      {view === 'replies' ? <Replies data={data} /> : null}
      {view === 'deals' ? <Deals data={data} /> : null}
      {view === 'sent' ? <Sent range={rest[1] === 'week' ? 'week' : 'today'} data={data} /> : null}

      {view === 'today' && dashConfigured() ? (
        <div className="dash-shell" style={{ paddingBottom: 0 }}>
          <button
            className="dash-btn quiet"
            onClick={() => {
              void signOut().then(() => {
                setSession(null);
                navigate('/app/today');
              });
            }}
          >
            Sign out
          </button>
        </div>
      ) : null}

      <nav className="dash-nav" aria-label="Sections">
        <div className="dash-nav-inner">
          {nav.map((item) => (
            <a key={item.path} href={`#${item.path}`} aria-current={view === item.view || (view === 'lead' && item.view === 'calls') ? 'page' : undefined}>
              {item.label}
            </a>
          ))}
        </div>
      </nav>
    </div>
  );
}
