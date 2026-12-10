import type { DashData } from './useDashData';
import { dashConfig, money } from '../lib/dash/config';
import { callQueue, moneyTotals } from '../lib/dash/model';
import { navigate } from '../lib/router';

function startOfWeek(): Date {
  const now = new Date();
  const start = new Date(now);
  const day = (start.getDay() - dashConfig.calendar.weekStartsOn + 7) % 7;
  start.setDate(start.getDate() - day);
  start.setHours(0, 0, 0, 0);
  return start;
}

export function Today({ data }: { data: DashData }) {
  const queue = callQueue(data.leads, data.calls, data.deals);
  const todayKey = new Date().toLocaleDateString('en-CA');
  const weekStart = startOfWeek().getTime();
  const sentToday = data.sent.filter((s) => s.sent_at && new Date(s.sent_at).toLocaleDateString('en-CA') === todayKey).length;
  const sentWeek = data.sent.filter((s) => s.sent_at && new Date(s.sent_at).getTime() >= weekStart).length;
  const waiting = data.replies.filter((r) => !r.handled).length;
  const totals = moneyTotals(data.deals);

  const stat = (value: string | number, label: string, href: string) => (
    <a className="dash-stat" href={`#${href}`}>
      <div className="num">{value}</div>
      <div className="lab">{label}</div>
    </a>
  );

  return (
    <div className="dash-shell">
      <h1 className="dash-h1">Today.</h1>
      <p className="dash-sub">{queue.length ? `${queue.length} calls ready. Start with ${queue[0].lead.business}.` : 'The call list is clear.'}</p>

      <div className="dash-stat-grid">
        {stat(queue.length, 'Leads ready to call', '/app/calls')}
        {stat(waiting, 'Replies waiting', '/app/replies')}
        {stat(sentToday, 'Emails sent today', '/app/sent/today')}
        {stat(sentWeek, 'Emails sent this week', '/app/sent/week')}
        {stat(money(totals.quoted), 'Quoted', '/app/deals')}
        {stat(money(totals.won), 'Won', '/app/deals')}
      </div>

      <div className="dash-label">Work</div>
      <a className="dash-card" href="#/app/calls">
        <div className="title" style={{ fontWeight: 640, fontSize: 19 }}>Start calls</div>
        <div className="dash-meta">{queue.length} ready, one at a time.</div>
      </a>
      <a className="dash-card" href="#/app/replies">
        <div style={{ fontWeight: 640, fontSize: 19 }}>Answer replies</div>
        <div className="dash-meta">{waiting ? `${waiting} waiting for an answer.` : 'No reply waits.'}</div>
      </a>
      <a className="dash-card" href="#/app/deals">
        <div style={{ fontWeight: 640, fontSize: 19 }}>Money</div>
        <div className="dash-meta">
          {money(totals.quoted)} quoted, {money(totals.won)} won.
        </div>
      </a>

      <div className="dash-label">The desk</div>
      <button className="dash-card" onClick={() => navigate('/today')}>
        <div style={{ fontWeight: 620 }}>Open the full desk</div>
        <div className="dash-meta">Leads, call sheet, emails and scoring on a wide screen.</div>
      </button>

      {data.source === 'file' ? (
        <div className="dash-banner">
          The database is not connected. Leads come from the local file, so calls, deals and replies cannot be saved yet.
        </div>
      ) : null}
      {data.pending ? <div className="dash-banner warn">{data.pending} change{pendingLabel(data.pending)} waiting to save. Tap Sync.</div> : null}
    </div>
  );
}

function pendingLabel(n: number): string {
  return n === 1 ? '' : 's';
}
