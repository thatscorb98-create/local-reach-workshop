import type { EmailCheck, EmailDraft, Lead } from './types';
import { scoreLead } from './scoring';
import { buildDraft, checkEmail } from './emails';
import { emailConfig, scoringConfig } from './scoring';

export interface EmailRow {
  lead: Lead;
  draft: EmailDraft;
  check: EmailCheck;
  sentAt?: string;
}

export function emailEligibility(lead: Lead): string | null {
  if (lead.status === 'opted_out') return 'Opted out';
  if (lead.status === 'contacted') return 'Already contacted';
  if (!lead.email) return 'No email';
  return null;
}

export function emailBatch(leads: Lead[], sent: { leadId: string; date: string }[], date: string): Lead[] {
  const cap = emailConfig.daily.emailCap;
  const sentToday = new Set(sent.filter((s) => s.date === date).map((s) => s.leadId));
  const sentBefore = new Set(sent.filter((s) => s.date !== date).map((s) => s.leadId));
  const eligible = leads
    .filter((l) => emailEligibility(l) === null && !sentBefore.has(l.id))
    .sort((a, b) => {
      const aToday = sentToday.has(a.id) ? 1 : 0;
      const bToday = sentToday.has(b.id) ? 1 : 0;
      if (aToday !== bToday) return bToday - aToday;
      return scoreLead(b).score - scoreLead(a).score;
    });
  return eligible.slice(0, Math.max(cap, eligible.filter((l) => sentToday.has(l.id)).length));
}

export function emailRows(leads: Lead[], sent: { leadId: string; date: string; at: string }[], date: string, variants: Record<string, number>): EmailRow[] {
  return emailBatch(leads, sent, date).map((lead) => {
    const offer = scoreLead(lead).bestOffer;
    const draft = buildDraft(lead, offer, emailConfig, variants[lead.id] ?? 0, scoringConfig.thresholds.manyUnanswered);
    return {
      lead,
      draft,
      check: checkEmail(draft, lead, offer, emailConfig),
      sentAt: sent.find((s) => s.leadId === lead.id)?.at,
    };
  });
}

export function callsBatch(leads: Lead[], date: string, sent: { leadId: string }[]): Lead[] {
  return leads
    .filter((l) => l.status === 'new' && l.phone && !sent.some((s) => s.leadId === l.id))
    .sort((a, b) => scoreLead(b).score - scoreLead(a).score)
    .slice(0, emailConfig.daily.callBatch);
}

export function todayLeads(leads: Lead[]): Lead[] {
  return leads
    .filter((l) => l.status !== 'opted_out')
    .sort((a, b) => scoreLead(b).score - scoreLead(a).score)
    .slice(0, emailConfig.daily.leadBatch);
}

export function callScript(lead: Lead): string {
  const { bestOffer } = scoreLead(lead);
  const siteLine: Record<string, string> = {
    none: 'there is no website on your Google listing',
    broken: 'the website link on your Google listing does not load',
    outdated: 'your website looks out of date next to other local sites',
    not_mobile: 'your website is hard to use on a phone',
    ok: 'your website is in good shape',
  };
  const unanswered = lead.google.unansweredReviews;
  return [
    `Hi, this is Corbin from Local Reach Workshop. Is this a good time to talk about ${lead.business}?`,
    `I'm calling businesses in ${lead.neighborhood}. I noticed ${siteLine[lead.website.status] ?? siteLine.ok}. You have ${lead.google.rating.toFixed(1)} stars from ${lead.google.reviews} reviews, and ${unanswered} ${unanswered === 1 ? 'review' : 'reviews'} with no reply.`,
    `I help local shops with ${bestOffer.label.toLowerCase()} work — ${bestOffer.priceLabel} ${bestOffer.priceNote}.`,
    `I can put together a preview for ${lead.business} and send it today, no charge and no commitment. Would that be useful?`,
    `If they ask about time: the preview takes a day, the full work about a week.`,
    `If they say not now: no problem, I'll send the preview by email and you can look when it suits.`,
  ].join('\n\n');
}
