import type { Lead } from '../lib/types';
import { miles } from '../lib/format';
import { scoreLead, websiteLabel } from '../lib/scoring';
import { channelLabel, hasVerifiedEmail } from '../lib/channels';
import { observationDetail } from '../lib/observation';
import { navigate } from '../lib/router';
import { OfferChip, ScoreValue } from './ui';

export function LeadCard({ lead, showPhone = false }: { lead: Lead; showPhone?: boolean }) {
  const result = scoreLead(lead);
  const rating = typeof lead.google.rating === 'number' ? `${lead.google.rating.toFixed(1)}★` : 'no rating';
  const reviews = typeof lead.google.reviews === 'number' ? `${lead.google.reviews} rev` : 'no review count';
  const observation = observationDetail(lead);
  return (
    <button className="lead-card" onClick={() => navigate(`/leads/${lead.id}`)} aria-label={`Open ${lead.business}`}>
      <span>
        <span className="lead-title">{lead.business}</span>
        <span className="lead-meta" style={{ display: 'block' }}>
          {lead.category} · {lead.neighborhood}
          {lead.countryCode ? `, ${lead.countryCode}` : ''} · {miles(lead.distanceMiles)}
        </span>
        <span className="lead-facts">
          <OfferChip offer={result.bestOffer} />
          <span className="chip">
            {lead.countryCode ?? 'US'} · {lead.currency ?? 'USD'}
          </span>
          <span className={`chip ${lead.website.status === 'ok' ? '' : 'warn'}`}>{websiteLabel(lead)}</span>
          <span className="chip">{rating} · {reviews}</span>
          <span className={`chip ${lead.phone || hasVerifiedEmail(lead) ? 'ok' : ''}`}>{channelLabel(lead)}</span>
          <span className="chip" title={observation?.text ?? 'No stored fact supports an observation yet.'}>
            {observation ? `Why: ${observation.label}` : 'No observation yet'}
          </span>
          <span className="presence">
            <span className={hasVerifiedEmail(lead) ? 'on' : 'off'}>email</span>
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
  if (lead.status === 'replied') parts.push('replied');
  if (lead.status === 'bounced') parts.push('bounced');
  if (lead.status === 'opted_out' || lead.doNotContact) parts.push('do not contact');
  if (!parts.length) return null;
  return <span className="lead-meta" style={{ textAlign: 'right' }}>{parts.join(' · ')}</span>;
}
