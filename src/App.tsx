import { useEffect, useState } from 'react';
import { currentPath, navigate } from './lib/router';
import { useAppState } from './lib/useStore';
import { mergeLeads, setLoad } from './lib/store';
import { loadRemoteLeads } from './lib/leadSource';
import { TodayPage } from './pages/Today';
import { LeadsPage } from './pages/Leads';
import { EmailsPage } from './pages/Emails';
import { CallsPage } from './pages/Calls';
import { ScoringPage } from './pages/Scoring';
import { HowItWorksPage } from './pages/HowItWorks';
import { PreviewPage } from './pages/Preview';

const tabs = [
  { path: '/today', label: 'Today' },
  { path: '/leads', label: 'Leads' },
  { path: '/emails', label: 'Emails' },
  { path: '/calls', label: 'Calls' },
  { path: '/scoring', label: 'Scoring' },
  { path: '/how', label: 'How it works' },
];

export default function App() {
  const [path, setPath] = useState(currentPath());
  const state = useAppState();
  const segments = path.split('/').filter(Boolean);
  const page = segments[0] ?? 'today';

  useEffect(() => {
    const onHash = () => {
      setPath(currentPath());
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoad({ loadStatus: 'loading', loadError: undefined });
    loadRemoteLeads()
      .then((remote) => {
        if (cancelled) return;
        if (remote.leads.length) mergeLeads(remote.leads, remote.source === 'supabase' ? 'supabase' : 'search', remote.fetchedAt);
        setLoad({
          loadStatus: remote.error ? 'error' : 'ready',
          loadSource: remote.source === 'none' ? undefined : remote.source,
          loadError: remote.error,
          lastLoadedAt: new Date().toISOString(),
        });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setLoad({ loadStatus: 'error', loadError: err instanceof Error ? err.message : 'Could not load leads' });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="app">
      <header className="topbar">
        <div className="topbar-inner">
          <button
            className="brand"
            onClick={() => navigate('/today')}
            style={{ border: 0, background: 'transparent', padding: 0, cursor: 'pointer' }}
            aria-label="Local Reach Workshop home"
          >
            <span className="brand-mark">LR</span>
            <span style={{ textAlign: 'left' }}>
              <span className="brand-name" style={{ display: 'block' }}>Local Reach Workshop</span>
              <span className="brand-sub">Cleveland lead desk</span>
            </span>
          </button>
          <nav className="tabs" aria-label="Pages">
            {tabs.map((tab) => (
              <button
                key={tab.path}
                className={`tab ${`/${page}` === tab.path ? 'active' : ''}`}
                onClick={() => navigate(tab.path)}
              >
                {tab.label}
              </button>
            ))}
          </nav>
          {state.loadStatus === 'loading' ? <span className="chip">Loading leads…</span> : null}
          {state.loadSource ? <span className="chip">{state.loadSource === 'supabase' ? 'Supabase' : 'leads.json'}</span> : null}
        </div>
      </header>

      {page === 'today' ? <TodayPage /> : null}
      {page === 'leads' ? <LeadsPage openId={segments[1] ? decodeURIComponent(segments[1]) : undefined} /> : null}
      {page === 'emails' ? <EmailsPage /> : null}
      {page === 'calls' ? <CallsPage /> : null}
      {page === 'scoring' ? <ScoringPage /> : null}
      {page === 'how' ? <HowItWorksPage /> : null}
      {page === 'preview' ? <PreviewPage leadId={decodeURIComponent(segments[1] ?? '')} buildId={decodeURIComponent(segments[2] ?? '')} /> : null}
      {!['today', 'leads', 'emails', 'calls', 'scoring', 'how', 'preview'].includes(page) ? <TodayPage /> : null}

      <footer className="footer">
        <div className="footer-inner">
          <span>Local Reach Workshop · Cleveland, Ohio · {state.leads.length} leads in this browser</span>
          <span>Weights: config/scoring.json · Email rules: config/email.json · Supabase or local JSON</span>
        </div>
      </footer>
    </div>
  );
}
