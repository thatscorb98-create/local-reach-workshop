import { useEffect, useState } from 'react';
import './dash.css';
import './theme.css';
import './desk.css';
import { activeSession, dashConfigured, loadSession, signOut, type Session } from '../lib/dash/auth';
import { dashConfig } from '../lib/dash/config';
import { useDashData } from './useDashData';
import { SignIn } from './SignIn';
import { Today } from './Today';
import { CallList } from './CallList';
import { LeadView } from './LeadView';
import { Replies } from './Replies';
import { Deals } from './Deals';
import { Sent } from './Sent';
import { DeskLeads } from './DeskLeads';
import { DeskSheet } from './DeskSheet';
import { DeskEmails } from './DeskEmails';
import { DeskScoring } from './DeskScoring';
import { dashNav } from './nav';
import { CommandBar } from './CommandBar';

const OWNER = dashConfig.signIn.email.toLowerCase();

export function DashApp({ rest, linkError }: { rest: string[]; linkError?: string | null }) {
  const data = useDashData();
  const [session, setSession] = useState<Session | null | 'checking'>('checking');
  const view = rest[0] ?? 'today';

  useEffect(() => {
    if (!dashConfigured()) {
      setSession(null);
      return;
    }
    activeSession()
      .then((found) => setSession(found))
      .catch(() => setSession(loadSession()));
  }, []);

  const email = session && session !== 'checking' ? session.email : '';
  const signedIn = Boolean(email) || !dashConfigured();
  const owner = !email || email.toLowerCase() === OWNER;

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
    return <SignIn error={linkError ?? null} onSignedIn={() => activeSession().then(setSession).catch(() => setSession(loadSession()))} />;
  }

  if (!owner) {
    return (
      <div className="dash">
        <div className="dash-shell" style={{ paddingTop: 48 }}>
          <div className="dash-brand" style={{ fontSize: 14, letterSpacing: '0.06em', textTransform: 'uppercase' }}>
            {dashConfig.business.name}
          </div>
          <h1 className="dash-h1">This dashboard is for the owner's account.</h1>
          <p className="dash-sub">
            You are signed in as {email}. This page only works for {dashConfig.signIn.email}. Sign out, then send a new link to the owner's address.
          </p>
          <button
            className="dash-btn primary"
            onClick={() => {
              void signOut().then(() => setSession(null));
            }}
          >
            Sign out
          </button>
        </div>
      </div>
    );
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

      {view === 'today' ? (
        <Today
          data={data}
          signedInAs={email}
          onSignOut={() => {
            void signOut().then(() => setSession(null));
          }}
        />
      ) : null}
      {view === 'calls' ? <CallList data={data} /> : null}
      {view === 'lead' ? <LeadView id={decodeURIComponent(rest[1] ?? '')} data={data} /> : null}
      {view === 'replies' ? <Replies data={data} /> : null}
      {view === 'deals' ? <Deals data={data} /> : null}
      {view === 'sent' ? <Sent range={rest[1] === 'week' ? 'week' : 'today'} data={data} /> : null}
      {view === 'leads' ? <DeskLeads data={data} /> : null}
      {view === 'sheet' ? <DeskSheet data={data} /> : null}
      {view === 'emails' ? <DeskEmails data={data} /> : null}
      {view === 'scoring' ? <DeskScoring /> : null}

      <CommandBar data={data} />

      <nav className="dash-nav" aria-label="Sections">
        <div className="dash-nav-inner">
          {dashNav.map((item) => (
            <a key={item.path} href={`#${item.path}`} aria-current={view === item.view || (view === 'lead' && item.view === 'calls') ? 'page' : undefined}>
              {item.label}
            </a>
          ))}
        </div>
      </nav>
    </div>
  );
}
