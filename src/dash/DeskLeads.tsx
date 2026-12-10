// Every lead in the owner's table, best score first. Read only.
import type { DashData } from './useDashData';
import { Desk } from './Desk';

const STATUS_LABEL: Record<string, string> = {
  new: 'New',
  contacted: 'Contacted',
  replied: 'Replied',
  done: 'Done',
  skipped: 'Skipped',
  opted_out: 'Do not contact',
  bounced: 'Bounced',
};

const SITE_LABEL: Record<string, string> = {
  none: 'No website',
  ok: 'Website ok',
  broken: 'Website broken',
  outdated: 'Website old',
  not_mobile: 'Website not on a phone',
  unknown: 'Website unknown',
};

export function DeskLeads({ data }: { data: DashData }) {
  const leads = [...data.leads].sort((a, b) => b.score - a.score);
  const withPhone = leads.filter((lead) => Boolean(lead.phone && lead.phone.trim())).length;

  return (
    <Desk
      active="leads"
      title="Leads"
      lede={`${leads.length} businesses, best score first. ${withPhone} have a phone. The list is read only; a call or a command changes a lead.`}
    >
      <section className="desk-panel">
        <div className="t-panel-head">
          <div>
            <div className="t-panel-label">All leads</div>
            <div className="t-panel-title">{leads.length} in the list</div>
          </div>
          <div className="t-panel-note">Score, trade, area, status</div>
        </div>

        {leads.length ? (
          <div className="desk-list">
            {leads.map((lead) => (
              <a className="desk-row" key={lead.id} href={`#/app/lead/${encodeURIComponent(lead.id)}`}>
                <div>
                  <div className="desk-name">{lead.business}</div>
                  <div className="desk-line">
                    {[
                      lead.category || 'No trade',
                      lead.neighborhood || 'No area',
                      STATUS_LABEL[lead.status] ?? lead.status,
                      SITE_LABEL[lead.websiteStatus ?? 'unknown'] ?? SITE_LABEL.unknown,
                    ].join(' · ')}
                  </div>
                </div>
                <div className="desk-num">{lead.score}</div>
              </a>
            ))}
          </div>
        ) : (
          <p className="desk-empty">No lead in the table yet. Run the finder, then tap Sync.</p>
        )}
      </section>
    </Desk>
  );
}
