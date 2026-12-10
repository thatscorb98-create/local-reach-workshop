import { useEffect, useMemo, useState } from 'react';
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
import { LeadProfilePage } from './pages/LeadProfile';
import { CallQueuePage } from './pages/CallQueue';
import { configIssues } from './lib/rules';
import { DashApp } from './dash/DashApp';
import { saveSession, takeLinkTokens } from './lib/dash/auth';

const tabs = [
  { path: '/today', label: 'Today' },
  { path: '/leads', label: 'Leads' },
  { path: '/emails', label: 'Emails' },
  { path: '/calls', label: 'Calls' },
  { path: '/scoring', label: 'Scoring' },
  { path: '/how', label: 'How it works' },
];

export default function App() {
  // The sign-in link comes back as a bare fragment (#access_token=…), so the
  // tokens must be read before any route is chosen. This runs once, puts the
  // page on the dashboard route and drops the tokens from the address bar.
  const [link] = useState(() => {
    const found = takeLinkTokens();
    if (found.session) saveSession(found.session);
    return found;
  });
  const [path, setPath] = useState(currentPath());
  const state = useAppState();
  const segments = path.split('/').filter(Boolean);
  // The phone dashboard is the front door. The desk keeps its own pages.
  const page = segments[0] ?? 'app';
  const configConflicts = useMemo(() => configIssues(), []);

  useEffect(() => {
    const onHash = () => {
      setPath(currentPath());
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    // The dashboard reads the lrw_ tables on its own. The old lead source is
    // for the preview pages only, so a desk page never calls it.
    if (currentPath().startsWith('/app')) return;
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

  if (page === 'app') return <DashApp rest={segments.slice(1)} linkError={link.error} />;

  if (configConflicts.length) {
    return (
      <div className="page">
        <div className="card" style={{ marginTop: 40, borderColor: 'var(--bad)' }}>
          <h1 style={{ fontSize: 22 }}>Config conflict — the app stopped.</h1>
          <p className="sub">Two settings disagree. Fix one of each pair before using the desk.</p>
          <ul className="fail-list" style={{ marginTop: 10 }}>
            {configConflicts.map((issue, i) => (
              <li key={i}>
                <span className="mono">{issue.keyA}</span> = <b>{JSON.stringify(issue.valueA)}</b> and <span className="mono">{issue.keyB}</span> ={' '}
                <b>{JSON.stringify(issue.valueB)}</b>. {issue.message}
              </li>
            ))}
          </ul>
        </div>
      </div>
    );
  }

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
              <span className="brand-sub">Daily lead desk</span>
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
      {page === 'lead' ? <LeadProfilePage leadId={decodeURIComponent(segments[1] ?? '')} /> : null}
      {page === 'emails' ? <EmailsPage /> : null}
      {page === 'calls' && segments[1] === 'queue' ? <CallQueuePage /> : null}
      {page === 'calls' && segments[1] !== 'queue' ? <CallsPage /> : null}
      {page === 'scoring' ? <ScoringPage /> : null}
      {page === 'how' ? <HowItWorksPage /> : null}
      {page === 'preview' ? <PreviewPage leadId={decodeURIComponent(segments[1] ?? '')} buildId={decodeURIComponent(segments[2] ?? '')} /> : null}
      {!['today', 'leads', 'lead', 'emails', 'calls', 'scoring', 'how', 'preview'].includes(page) ? <TodayPage /> : null}

      <footer className="footer">
        <div className="footer-inner">
          <span>Local Reach Workshop · {state.leads.length} leads in this browser · worldwide markets</span>
          <span>Rules: config/rules.json · Weights: config/scoring.json · Limits: config/limits.json</span>
        </div>
      </footer>
    </div>
  );
}
