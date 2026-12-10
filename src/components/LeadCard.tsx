import type { Lead } from '../lib/types';
import { miles } from '../lib/format';
import { scoreLead } from '../lib/scoring';
import { navigate } from '../lib/router';
import { OfferChip, ScoreValue } from './ui';

export function LeadCard({ lead, showPhone = false }: { lead: Lead; showPhone?: boolean }) {
  const result = scoreLead(lead);
  return (
    <button className="lead-card" onClick={() => navigate(`/leads/${lead.id}`)} aria-label={`Open ${lead.business}`}>
      <span>
        <span className="lead-title">{lead.business}</span>
        <span className="lead-meta" style={{ display: 'block' }}>
          {lead.category} · {lead.neighborhood} · {miles(lead.distanceMiles)}
        </span>
        <span className="lead-facts">
          <OfferChip offer={result.bestOffer} />
          <span className={`chip ${lead.website.status === 'ok' ? '' : 'warn'}`}>
            {lead.website.status === 'ok' ? 'site ok' : lead.website.status === 'none' ? 'no site' : lead.website.status.replace('_', ' ')}
          </span>
          <span className="chip">{lead.google.rating.toFixed(1)}★ · {lead.google.reviews} rev</span>
          <span className="presence">
            <span className={lead.email ? 'on' : 'off'}>email</span>
            <span className={lead.phone ? 'on' : 'off'}>phone</span>
          </span>
        </span>
      </span>
      <span className="lead-side">
        <ScoreValue score={result.score} band={result.band} />
        {signalLine(lead, showPhone)}
      </span>
    </button>
  );
}

function signalLine(lead: Lead, showPhone: boolean) {
  const parts: string[] = [];
  if (showPhone && lead.phone) parts.push(lead.phone);
  if (lead.status === 'contacted') parts.push('contacted');
  if (lead.status === 'opted_out') parts.push('do not contact');
  if (!parts.length) return null;
  return <span className="lead-meta" style={{ textAlign: 'right' }}>{parts.join(' · ')}</span>;
}
