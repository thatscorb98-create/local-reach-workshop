import type { DashData } from './useDashData';
import { dashConfig, money } from '../lib/dash/config';
import { callQueue, centsToDollars, moneyTotals } from '../lib/dash/model';
import { navigate } from '../lib/router';

function startOfWeek(): Date {
  const now = new Date();
  const start = new Date(now);
  const day = (start.getDay() - dashConfig.calendar.weekStartsOn + 7) % 7;
  start.setDate(start.getDate() - day);
  start.setHours(0, 0, 0, 0);
  return start;
}

export function Today({ data, signedInAs, onSignOut }: { data: DashData; signedInAs: string; onSignOut: () => void }) {
  const queue = callQueue(data.leads, data.calls, data.deals);
  const todayKey = new Date().toLocaleDateString('en-CA');
  const weekStart = startOfWeek().getTime();
  const sentToday = data.sent.filter((s) => s.sent_at && new Date(s.sent_at).toLocaleDateString('en-CA') === todayKey).length;
  const sentWeek = data.sent.filter((s) => s.sent_at && new Date(s.sent_at).getTime() >= weekStart).length;
  const waiting = data.replies.filter((r) => !r.handled).length;
  const totals = moneyTotals(data.deals);

  const stat = (value: string | number, label: string, href: string) => (
    <a className="dash-stat" href={`#${href}`} key={label}>
      <div className="num">{value}</div>
      <div className="lab">{label}</div>
    </a>
  );

  return (
    <div className="dash-shell">
      <h1 className="dash-h1">Today.</h1>
      <p className="dash-sub">{queue.length ? `${queue.length} calls ready. Start with ${queue[0].business}.` : 'The call list is clear.'}</p>

      <div className="dash-stat-grid">
        {stat(queue.length, 'Leads ready to call', '/app/calls')}
        {stat(waiting, 'Replies waiting', '/app/replies')}
        {stat(sentToday, 'Emails sent today', '/app/sent/today')}
        {stat(sentWeek, 'Emails sent this week', '/app/sent/week')}
        {stat(money(centsToDollars(totals.quoted)), 'Quoted', '/app/deals')}
        {stat(money(centsToDollars(totals.won)), 'Won', '/app/deals')}
      </div>

      <div className="dash-label">Work</div>
      <a className="dash-card" href="#/app/calls">
        <div style={{ fontWeight: 640, fontSize: 19 }}>Start calls</div>
        <div className="dash-meta">{queue.length} ready, one at a time.</div>
      </a>
      <a className="dash-card" href="#/app/replies">
        <div style={{ fontWeight: 640, fontSize: 19 }}>Answer replies</div>
        <div className="dash-meta">{waiting ? `${waiting} waiting for an answer.` : 'No reply waits.'}</div>
      </a>
      <a className="dash-card" href="#/app/deals">
        <div style={{ fontWeight: 640, fontSize: 19 }}>Money</div>
        <div className="dash-meta">
          {money(centsToDollars(totals.quoted))} quoted, {money(centsToDollars(totals.won))} won.
        </div>
      </a>

      <div className="dash-label">The desk</div>
      <button className="dash-card" onClick={() => navigate('/today')}>
        <div style={{ fontWeight: 620 }}>Open the full desk</div>
        <div className="dash-meta">Leads, call sheet, emails and scoring on a wide screen.</div>
      </button>

      {data.source === 'file' ? (
        <div className="dash-banner">
          You are signed out of the database. This is a read-only view of the leads file; calls, deals and replies are not saved.
        </div>
      ) : null}
      {data.pending ? (
        <div className="dash-banner">
          {data.pending} change{data.pending === 1 ? '' : 's'} waiting to save. Tap Sync.
        </div>
      ) : null}

      <div className="dash-label">Account</div>
      <div className="dash-card">
        <div className="dash-meta">Signed in as</div>
        <div style={{ fontWeight: 620, wordBreak: 'break-word', marginBottom: 12 }}>{signedInAs || 'not signed in'}</div>
        <button className="dash-btn" onClick={onSignOut}>Sign out</button>
      </div>
    </div>
  );
}
