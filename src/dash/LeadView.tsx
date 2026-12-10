import type { DashData } from './useDashData';
import { money, offerById } from '../lib/dash/config';
import { lastContact } from '../lib/dash/model';

export function LeadView({ id, data }: { id: string; data: DashData }) {
  const lead = data.leads.find((l) => l.id === id);
  if (!lead) {
    return (
      <div className="dash-shell">
        <h1 className="dash-h1">Lead not found.</h1>
        <p className="dash-sub">It may have moved out of the list. Tap Sync on the leads list.</p>
        <a className="dash-btn" href="#/app/calls">Back to calls</a>
      </div>
    );
  }
  const last = lastContact(lead, data.calls, data.deals);
  const phoneDigits = (lead.phone ?? '').replace(/[^\d+]/g, '');

  return (
    <div className="dash-shell">
      <a className="dash-back" href="#/app/today">← Today</a>
      <h1 className="dash-h1" style={{ marginTop: 0 }}>{lead.business}</h1>
      <p className="dash-sub">
        {lead.category}
        {lead.neighborhood ? ` · ${lead.neighborhood}` : ''}
      </p>

      <div className="dash-card">
        <div className="dash-meta">Score</div>
        <div style={{ fontSize: 28, fontWeight: 680 }}>{lead.score}<span className="dash-meta" style={{ fontSize: 15, fontWeight: 400 }}> / 100</span></div>

        <div className="dash-label" style={{ marginTop: 14 }}>Why we call</div>
        <div style={{ fontSize: 17 }}>{lead.reason}</div>

        <div className="dash-label" style={{ marginTop: 14 }}>Offer</div>
        <div style={{ fontSize: 17 }}>
          {lead.offer.label} · {money(lead.offer.price)} <span className="dash-meta">{lead.offer.priceNote}</span>
        </div>
        <div className="dash-meta" style={{ marginTop: 6 }}>{offerById(lead.offer.id)?.pitch}</div>
      </div>

      <div className="dash-card">
        {phoneDigits ? (
          <>
            <div className="dash-label" style={{ marginTop: 0 }}>Phone</div>
            <a className="dash-phone" href={`tel:${phoneDigits}`}>{lead.phone}</a>
            <a className="dash-btn primary" href={`tel:${phoneDigits}`}>Call</a>
          </>
        ) : (
          <div className="dash-meta">No phone on file.</div>
        )}

        <div className="dash-label">Address</div>
        <div>{lead.address || lead.neighborhood || 'Not on file'}</div>

        <div className="dash-label">Website</div>
        {lead.websiteUrl ? (
          <a className="dash-link" href={lead.websiteUrl} target="_blank" rel="noreferrer">{lead.websiteUrl}</a>
        ) : (
          <div className="dash-meta">No website found</div>
        )}

        <div className="dash-label">Status</div>
        <div>{lead.status.replaceAll('_', ' ')}</div>

        <div className="dash-label">Last contact</div>
        <div>{last ? `${new Date(last.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} · ${last.label}` : 'Not contacted yet'}</div>
      </div>

      <a className="dash-btn" href="#/app/calls">Back to the call list</a>
    </div>
  );
}
