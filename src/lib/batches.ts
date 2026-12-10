import type { ChannelPlan, EmailCheck, EmailDraft, EmailKind, Lead } from './types';
import { emailConfig, scoreLead, scoringConfig } from './scoring';
import { buildDraft, buildFollowUpDraft, checkEmail } from './emails';
import { dailyPlan, demoUrlFor, hasVerifiedEmail } from './channels';
import { rulesConfig } from './rules';
import { FIXTURE_REFUSAL, isFixtureLead } from './fixtures';
import { junkReason } from './junk';
import { noDraftReason, recentUses, tradeGroupFor, varietyConflict, varietyIssues } from './variety';

export interface EmailRow {
  lead: Lead;
  kind: EmailKind;
  draft: EmailDraft | null;
  check: EmailCheck;
  sentAt?: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;

// One send per run by default: one email plus the configured gap finishes
// inside the five minute command cap. --limit N (or BATCH_LIMIT) asks for more.
// The warm-up cap still applies on top of this number.
export function sendsPerRun(limitFlag = 0, envLimit = 0): number {
  const asked =
    Number(limitFlag) > 0 ? Math.floor(Number(limitFlag)) : Number(envLimit) > 0 ? Math.floor(Number(envLimit)) : 0;
  return asked > 0 ? asked : 1;
}

const heldFor = (reason: string): EmailCheck => ({ ok: false, failures: [reason], words: 0 });

export function followUpAfterDays(): number {
  return emailConfig.daily.followUpAfterDays ?? 4;
}

// One first email, at most one follow-up. The count comes from the lead's own
// record, so the site and the scheduler agree.
export function sendsFor(lead: Lead): number {
  const followUps = lead.followUps ?? 0;
  if (lead.contactedAt || lead.lastSentAt || lead.status === 'contacted' || lead.status === 'replied' || lead.status === 'bounced' || lead.status === 'opted_out') {
    return 1 + followUps;
  }
  return 0;
}

export function lastSentFor(lead: Lead): string | undefined {
  return lead.lastSentAt ?? lead.contactedAt;
}

export function followUpDueAt(lead: Lead): Date | null {
  const last = lastSentFor(lead);
  if (!last) return null;
  return new Date(new Date(last).getTime() + followUpAfterDays() * DAY_MS);
}

// Returns null only when this lead may receive an email today. Anything else
// is a human-readable reason it is held.
export function emailEligibility(lead: Lead, now = new Date()): string | null {
  if (isFixtureLead(lead)) return FIXTURE_REFUSAL;
  const junk = junkReason(lead);
  if (junk) return `Junk gate: ${junk} — not a business, so no email and no call`;
  if (lead.doNotContact || lead.status === 'opted_out') return 'Do not contact';
  if (lead.status === 'replied') return 'Replied — no more email';
  if (lead.status === 'bounced') return 'Bounced';
  if (!tradeGroupFor(lead)) return 'No trade group for this category — no demo and no email';
  if (!lead.email?.trim()) return 'No email — call or use the form instead';
  if (!hasVerifiedEmail(lead)) return 'Email not verified — kept out of the sending pool';
  const sends = sendsFor(lead);
  if (sends >= 2) return 'Two emails already sent';
  if (sends === 1) {
    const due = followUpDueAt(lead);
    if (!due) return 'Follow-up needs a send date';
    if (now.getTime() < due.getTime()) {
      return `Follow-up on ${due.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
    }
  }
  return null;
}

export function emailKindFor(lead: Lead): EmailKind {
  return sendsFor(lead) === 0 ? 'first' : 'follow-up';
}

function byScore(a: Lead, b: Lead): number {
  return scoreLead(b).score - scoreLead(a).score;
}

// The day's plan, best lead first. Email rows are exactly the leads that may
// receive an email today: the plan cannot list an email the batch will not
// send, and the batch cannot send an email the plan did not list.
export function planFor(leads: Lead[], now = new Date()): ChannelPlan {
  const ordered = [...leads].sort(byScore);
  return dailyPlan(ordered, rulesConfig.channels.planLimit, {
    channelAllowed: (lead, channel) => {
      // A call is planned from the cool band up (50), so a map lead with a
      // phone and no website reaches the queue. The 20-slot cap still applies.
      const queueMin = scoringConfig.bands.find((b) => b.id === 'cool')?.min ?? rulesConfig.callSheet.warmMin;
      if (channel === 'call') return scoreLead(lead).score >= queueMin;
      if (channel === 'email') return emailEligibility(lead, now) === null;
      return true;
    },
    preferred: (lead) => (sendsFor(lead) === 1 ? 'email' : null),
  });
}

// The email queue is the plan's email rows, in plan order, inside the daily
// cap. Follow-ups that are due are already in the plan as email rows.
export function emailQueue(
  leads: Lead[],
  sent: { leadId: string; date: string }[],
  date: string,
  now = new Date(),
): { lead: Lead; kind: EmailKind }[] {
  const cap = emailConfig.daily.emailCap;
  const sentToday = new Set(sent.filter((s) => s.date === date).map((s) => s.leadId));
  return planFor(leads, now)
    .rows.filter((row) => row.option.channel === 'email' && !sentToday.has(row.lead.id))
    .slice(0, cap)
    .map((row) => ({ lead: row.lead, kind: emailKindFor(row.lead) }));
}

export function emailRows(leads: Lead[], sent: { leadId: string; date: string; at: string; kind?: EmailKind }[], date: string, variants: Record<string, number>): EmailRow[] {
  // The seven day history of the trade groups, read from the leads themselves.
  const recent = recentUses(leads);
  // Drafts build in order, so each one sees the picks already made in this batch.
  const used = [...recent];
  const rows: EmailRow[] = emailQueue(leads, sent, date).map(({ lead, kind }) => {
    const offer = scoreLead(lead).bestOffer;
    const draft =
      kind === 'first'
        ? buildDraft(lead, offer, emailConfig, variants[lead.id] ?? 0, scoringConfig.thresholds.manyUnanswered, used)
        : buildFollowUpDraft(lead, offer, emailConfig, scoringConfig.thresholds.manyUnanswered);
    const sentAt = [...sent].reverse().find((s) => s.leadId === lead.id)?.at;
    if (!draft) {
      return { lead, kind, draft: null, check: heldFor(noDraftReason(lead)), sentAt };
    }
    let check = checkEmail(draft, lead, offer, emailConfig);
    if (draft.variety) {
      const conflict = varietyConflict(draft.variety, used);
      used.push({ ...draft.variety, at: new Date().toISOString(), subject: draft.subject });
      if (conflict.length) check = { ok: false, failures: [`Variety gate: ${conflict.join('; ')}.`], words: check.words };
    }
    return { lead, kind, draft, check, sentAt };
  });

  // Two emails in one trade group must not read the same. The gate marks every
  // row it names, so neither one is sent.
  const issues = varietyIssues(rows.map((row) => ({ lead: row.lead, draft: row.draft })), new Date(), leads);
  if (issues.length) {
    for (const row of rows) {
      if (!row.draft) continue;
      const mine = issues.filter((issue) => issue.includes(row.lead.business));
      if (!mine.length) continue;
      row.check = { ok: false, failures: [`Variety gate: ${mine.join(' ')}`], words: row.check.words };
    }
  }
  return rows;
}

export function callsBatch(leads: Lead[], date: string, sent: { leadId: string }[]): Lead[] {
  void date;
  return leads
    .filter((l) => l.status === 'new' && !l.doNotContact && l.phone && !sent.some((s) => s.leadId === l.id))
    .sort((a, b) => scoreLead(b).score - scoreLead(a).score)
    .slice(0, emailConfig.daily.callBatch);
}

export function todayLeads(leads: Lead[]): Lead[] {
  return leads
    .filter((l) => !l.doNotContact && l.status !== 'opted_out' && l.status !== 'replied' && l.status !== 'bounced')
    .sort((a, b) => scoreLead(b).score - scoreLead(a).score)
    .slice(0, emailConfig.daily.leadBatch);
}

export function callScript(lead: Lead): string {
  const { bestOffer } = scoreLead(lead);
  const siteLine: Record<string, string> = {
    none: 'there is no website for you online that I could find',
    broken: 'the website link on your listing returns 404',
    outdated: 'your website looks out of date next to other local sites',
    not_mobile: 'your website is hard to use on a phone',
    ok: 'your website is in good shape',
    unknown: 'I could not tell from the search results how your website is doing',
  };
  const g = lead.google;
  const lines = [`Hi, this is Corbin from Local Reach Workshop. Is this a good time to talk about ${lead.business}?`];
  lines.push(`I'm calling businesses in ${lead.neighborhood}. From what I found, ${siteLine[lead.website.status] ?? siteLine.unknown}.`);
  if (typeof g.rating === 'number' || typeof g.reviews === 'number') {
    const rating = typeof g.rating === 'number' ? `${g.rating.toFixed(1)} stars` : 'a rating I could not confirm';
    const reviews = typeof g.reviews === 'number' ? `${g.reviews} reviews` : 'a review count I could not confirm';
    const unanswered = typeof g.unansweredReviews === 'number' ? `, and ${g.unansweredReviews} of them with no reply` : '';
    lines.push(`Your listing shows ${rating} from ${reviews}${unanswered}.`);
  }
  lines.push(`I help local shops with ${bestOffer.label.toLowerCase()} work — ${bestOffer.priceLabel} ${bestOffer.priceNote}.`);
  // The demo of this lead's own trade group only. Never another group's.
  const demo = demoUrlFor(lead);
  if (demo) lines.push(`If they ask for proof, I can send a sample I built for another local business: ${demo}`);
  lines.push(`I can put together a preview for ${lead.business} and send it today, no charge and no commitment. Would that be useful?`);
  lines.push('If they ask about time: the preview takes a day, the full work about a week.');
  lines.push("If they say not now: no problem, I'll send the preview by email and you can look when it suits.");
  return lines.join('\n\n');
}
