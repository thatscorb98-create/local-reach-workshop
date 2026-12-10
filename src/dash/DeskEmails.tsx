// Every email the sender wrote, newest first, with the business it went to.
import { Desk } from './Desk';
import type { DashData } from './useDashData';

function when(at: string | null): string {
  if (!at) return 'No date';
  return new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function tagClass(status: string): string {
  if (status === 'sent') return 'ok';
  if (status === 'held' || status === 'failed') return 'bad';
  return 'warm';
}

export function DeskEmails({ data }: { data: DashData }) {
  const byLead = new Map(data.leads.map((lead) => [lead.id, lead.business]));
  // Older send logs carry no lead id, so the address on the row finds the
  // business in the lead list. The business the sender stored wins over both.
  const byMail = new Map(
    data.leads.filter((lead) => lead.email).map((lead) => [String(lead.email).trim().toLowerCase(), lead.business]),
  );
  const rows = [...data.sent].sort((a, b) => new Date(b.at ?? 0).getTime() - new Date(a.at ?? 0).getTime());
  const sent = rows.filter((row) => (row.status ?? 'sent') === 'sent').length;

  return (
    <Desk
      active="emails"
      title="Emails"
      lede={`${rows.length} emails on record, ${sent} sent. The sender writes one first email and one follow-up per business.`}
    >
      <section className="desk-panel">
        <div className="t-panel-head">
          <div>
            <div className="t-panel-label">Send log</div>
            <div className="t-panel-title">Newest first</div>
          </div>
          <div className="t-panel-note">{rows.length} rows</div>
        </div>

        {rows.length ? (
          <div className="desk-list">
            {rows.map((row) => {
              const business =
                (row.business && row.business.trim()) ||
                (row.lead_id ? byLead.get(row.lead_id) : undefined) ||
                (row.to_email ? byMail.get(row.to_email.trim().toLowerCase()) : undefined);
              const status = row.status ?? 'sent';
              return (
                <div className="desk-row" key={row.id}>
                  <div>
                    <div className="desk-name">{row.subject || 'No subject'}</div>
                    <div className="desk-line">
                      {business || 'No lead on record'} · {when(row.at)}
                      <span className={`desk-tag ${tagClass(status)}`}>{status}</span>
                    </div>
                  </div>
                  <div className="desk-num desk-date">{row.at ? new Date(row.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '—'}</div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="desk-empty">No email on record yet. Run the sender from the desk, then tap Sync.</p>
        )}
      </section>
    </Desk>
  );
}
