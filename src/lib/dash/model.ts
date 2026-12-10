// The few rules the phone dashboard needs about a lead: is it ready for a call,
// what is the one reason to call, what do we pitch, and when did we last talk.
import { scoreLead } from '../scoring';
import type { Lead } from '../types';
import { dashConfig } from './config';
import type { CallRecord, DealRecord, ReplyRow } from './db';

export interface Scored {
  lead: Lead;
  score: number;
  reason: string;
  offer: ReturnType<typeof scoreLead>['bestOffer'];
}

export function scored(lead: Lead): Scored {
  const result = scoreLead(lead);
  return { lead, score: result.score, reason: result.bestOffer.reason, offer: result.bestOffer };
}

// A lead is ready to call when it has a phone, still needs work, clears the
// owner's call gate, and nothing has closed it.
export function callReady(leads: Lead[], calls: CallRecord[], deals: DealRecord[]): Scored[] {
  const closed = new Set(
    dashConfig.callOutcomes.filter((o) => o.close).map((o) => o.id),
  );
  const closedLeads = new Set<string>();
  for (const call of calls) if (closed.has(call.outcome) && call.lead_id) closedLeads.add(call.lead_id);
  for (const deal of deals) if (deal.stage === 'won' || deal.stage === 'lost') if (deal.lead_id) closedLeads.add(deal.lead_id);

  return leads
    .filter(
      (lead) =>
        Boolean(lead.phone && lead.phone.trim()) &&
        !lead.doNotContact &&
        lead.status !== 'opted_out' &&
        lead.status !== 'replied' &&
        lead.status !== 'bounced' &&
        !closedLeads.has(lead.id),
    )
    .map(scored)
    .filter((row) => row.score >= dashConfig.calls.minScore)
    .sort((a, b) => b.score - a.score)
    .slice(0, dashConfig.calls.perDay);
}

// The call queue is the ready list minus the leads already called today, so a
// finished call drops out of the queue by itself.
export function callQueue(leads: Lead[], calls: CallRecord[], deals: DealRecord[], today = new Date()): Scored[] {
  const day = today.toLocaleDateString('en-CA');
  const calledToday = new Set(
    calls.filter((call) => new Date(call.at).toLocaleDateString('en-CA') === day && call.lead_id).map((call) => call.lead_id as string),
  );
  return callReady(leads, calls, deals).filter((row) => !calledToday.has(row.lead.id));
}

export function lastContact(lead: Lead, calls: CallRecord[], deals: DealRecord[]): { at: string; label: string } | null {
  const rows: { at: string; label: string }[] = [];
  for (const call of calls) {
    if (call.lead_id !== lead.id) continue;
    const outcome = dashConfig.callOutcomes.find((o) => o.id === call.outcome)?.label ?? call.outcome;
    rows.push({ at: call.at, label: `Call: ${outcome}` });
  }
  for (const deal of deals) {
    if (deal.lead_id !== lead.id) continue;
    const stage = dashConfig.dealStages.find((s) => s.id === deal.stage)?.label ?? deal.stage;
    rows.push({ at: deal.at, label: `Deal ${stage.toLowerCase()}` });
  }
  if (lead.lastSentAt) rows.push({ at: lead.lastSentAt, label: 'Email sent' });
  else if (lead.contactedAt) rows.push({ at: lead.contactedAt, label: 'First contact' });
  rows.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
  return rows[0] ?? null;
}

// Replies from the table, newest first, plus a plain preview when the stored
// row has none.
export function replyRows(rows: ReplyRow[]): ReplyRow[] {
  return [...rows].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
}

export function previewOf(row: ReplyRow, max = 120): string {
  const text = (row.preview ?? '').replace(/\s+/g, ' ').trim();
  if (text.length <= max) return text;
  return `${text.slice(0, max).trimEnd()}…`;
}

export function moneyTotals(deals: DealRecord[]): { quoted: number; won: number; lost: number } {
  const totals = { quoted: 0, won: 0, lost: 0 };
  for (const deal of deals) {
    const amount = Number(deal.amount) || 0;
    if (deal.stage === 'won') totals.won += amount;
    else if (deal.stage === 'lost') totals.lost += amount;
    else totals.quoted += amount;
  }
  return totals;
}

export function dayKey(iso: string): string {
  return iso.slice(0, 10);
}

export function startOfWeek(now = new Date()): Date {
  const start = new Date(now);
  const day = (start.getDay() - dashConfig.calendar.weekStartsOn + 7) % 7;
  start.setDate(start.getDate() - day);
  start.setHours(0, 0, 0, 0);
  return start;
}
