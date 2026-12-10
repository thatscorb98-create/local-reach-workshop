import type { DashData } from './useDashData';
import { dashConfig } from '../lib/dash/config';

export function Sent({ range, data }: { range: 'today' | 'week'; data: DashData }) {
  const now = new Date();
  const start = new Date(now);
  if (range === 'week') {
    const day = (start.getDay() - dashConfig.calendar.weekStartsOn + 7) % 7;
    start.setDate(start.getDate() - day);
  }
  start.setHours(0, 0, 0, 0);
  const rows = data.sent.filter((row) => row.sent_at && new Date(row.sent_at).getTime() >= start.getTime());

  return (
    <div className="dash-shell">
      <a className="dash-back" href="#/app/today">← Today</a>
      <h1 className="dash-h1" style={{ marginTop: 0 }}>{range === 'today' ? 'Sent today.' : 'Sent this week.'}</h1>
      <p className="dash-sub">{rows.length} email{rows.length === 1 ? '' : 's'}.</p>

      {rows.length ? (
        rows.map((row) => (
          <div className="dash-list-item" key={row.id}>
            <div className="title">{row.subject || 'No subject'}</div>
            <div className="dash-meta">
              {row.sent_at ? new Date(row.sent_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : ''}
            </div>
          </div>
        ))
      ) : (
        <p className="dash-note">Nothing sent in this period. Sending runs from the desk, one email at a time.</p>
      )}
    </div>
  );
}
