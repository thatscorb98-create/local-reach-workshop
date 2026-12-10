// The few rules the phone dashboard needs about a lead: is it ready for a call,
// what is the one reason to call, what do we pitch, and when did we last talk.
// The leads come from lrw_leads, which already carries a score and a reason.
import { offersConfig, scoreLead } from '../scoring';
import { callScript } from '../batches';
import type { Lead, OfferDecision } from '../types';
import { dashConfig, offerById } from './config';
import type { CallRecord, DealRecord, LeadRow, ReplyRow } from './db';

export interface DashLead {
  id: string;
  business: string;
  category: string;
  neighborhood: string;
  address?: string;
  phone?: string;
  email?: string;
  websiteUrl?: string;
  websiteStatus?: string;
  score: number;
  reason: string;
  status: string;
  fetchedAt?: string;
  offer: OfferDecision;
  /** The first line to say on the call, from the call script in config. */
  firstLine: string;
}

function firstLineOf(lead: Lead): string {
  const script = callScript(lead).split('\n')[0] ?? '';
  const clean = script.replace(/\s+/g, ' ').trim();
  return clean.length > 150 ? `${clean.slice(0, 149).trimEnd()}…` : clean;
}

// The stored reason names the offer that fits, so the pitch on the phone
// matches the line the owner reads. A reason with no rule falls back to the
// scoring engine.
function offerForReason(reason: string): OfferDecision | null {
  const rule = offersConfig.rules.find((r) => r.reason === reason);
  const def = rule ? offerById(rule.offer) : undefined;
  if (!def) return null;
  return {
    id: def.id,
    label: def.label,
    price: def.price,
    priceLabel: def.priceLabel,
    priceNote: def.priceNote,
    reason,
    currency: 'USD',
    floor: Math.round(def.price * ((offersConfig as unknown as { pricing?: { floorPct?: number } }).pricing?.floorPct ?? 0.7)),
  };
}

function asLead(row: LeadRow): Lead {
  return {
    id: row.id,
    business: row.business,
    category: row.category ?? '',
    neighborhood: row.neighborhood ?? '',
    address: row.address ?? undefined,
    phone: row.phone ?? undefined,
    email: row.email ?? undefined,
    website: {
      status: (row.website_status as Lead['website']['status']) ?? 'unknown',
      url: row.website_url ?? undefined,
    },
    google: {},
    social: { platforms: [], lastPostDays: null, known: false },
    branding: {},
    sources: [],
    fetchedAt: row.fetched_at ?? new Date().toISOString(),
    source: 'supabase',
    status: 'new',
    followUps: 0,
    notes: [],
    builds: [],
  } as Lead;
}

export function dashLead(row: LeadRow): DashLead {
  const source = asLead(row);
  const computed = scoreLead(source);
  const stored = typeof row.score === 'number' && Number.isFinite(row.score) ? row.score : null;
  const reason = (row.reason ?? '').trim() || computed.bestOffer.reason;
  return {
    id: row.id,
    business: row.business,
    category: row.category ?? '',
    neighborhood: row.neighborhood ?? '',
    address: row.address ?? undefined,
    phone: row.phone ?? undefined,
    email: row.email ?? undefined,
    websiteUrl: row.website_url ?? undefined,
    websiteStatus: row.website_status ?? undefined,
    score: stored ?? computed.score,
    reason,
    status: row.status ?? 'new',
    fetchedAt: row.fetched_at ?? undefined,
    offer: offerForReason(reason) ?? computed.bestOffer,
    firstLine: firstLineOf(source),
  };
}

// The local leads file has no stored score or reason, so the same engine that
// scores the desk fills them in for a read-only preview.
export function dashLeadFromLead(lead: Lead): DashLead {
  const computed = scoreLead(lead);
  return {
    id: lead.id,
    business: lead.business,
    category: lead.category,
    neighborhood: lead.neighborhood,
    address: lead.address,
    phone: lead.phone,
    email: lead.email,
    websiteUrl: lead.website.url,
    websiteStatus: lead.website.status,
    score: computed.score,
    reason: computed.bestOffer.reason,
    status: lead.status,
    fetchedAt: lead.fetchedAt,
    offer: computed.bestOffer,
    firstLine: firstLineOf(lead),
  };
}

// A lead is ready to call when it has a phone, still needs work, clears the
// owner's call floor, and nothing has closed it.
export function callReady(leads: DashLead[], calls: CallRecord[], deals: DealRecord[]): DashLead[] {
  const closed = new Set(dashConfig.callOutcomes.filter((o) => o.close).map((o) => o.id));
  const closedLeads = new Set<string>();
  for (const call of calls) if (closed.has(call.outcome) && call.lead_id) closedLeads.add(call.lead_id);
  for (const deal of deals) if (deal.stage === 'won' || deal.stage === 'lost') if (deal.lead_id) closedLeads.add(deal.lead_id);

  return leads
    .filter(
      (lead) =>
        Boolean(lead.phone && lead.phone.trim()) &&
        lead.status !== 'opted_out' &&
        lead.status !== 'replied' &&
        lead.status !== 'bounced' &&
        lead.status !== 'done' &&
        lead.status !== 'skipped' &&
        !closedLeads.has(lead.id),
    )
    .filter((lead) => lead.score >= dashConfig.calls.minScore)
    .sort((a, b) => b.score - a.score)
    .slice(0, dashConfig.calls.perDay);
}

// The call queue is the ready list minus the leads already called today, so a
// finished call drops out of the queue by itself.
export function callQueue(leads: DashLead[], calls: CallRecord[], deals: DealRecord[], today = new Date()): DashLead[] {
  const day = today.toLocaleDateString('en-CA');
  const calledToday = new Set(
    calls.filter((call) => new Date(call.at).toLocaleDateString('en-CA') === day && call.lead_id).map((call) => call.lead_id as string),
  );
  return callReady(leads, calls, deals).filter((lead) => !calledToday.has(lead.id));
}

export function lastContact(lead: DashLead, calls: CallRecord[], deals: DealRecord[]): { at: string; label: string } | null {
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
  rows.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
  return rows[0] ?? null;
}

export function previewOf(row: ReplyRow, max = 120): string {
  const text = (row.preview ?? '').replace(/\s+/g, ' ').trim();
  if (text.length <= max) return text;
  return `${text.slice(0, max).trimEnd()}…`;
}

export function moneyTotals(deals: DealRecord[]): { quoted: number; won: number; lost: number } {
  const totals = { quoted: 0, won: 0, lost: 0 };
  for (const deal of deals) {
    const cents = Number(deal.amount_cents) || 0;
    if (deal.stage === 'won') totals.won += cents;
    else if (deal.stage === 'lost') totals.lost += cents;
    else totals.quoted += cents;
  }
  return totals;
}

export function dollarsToCents(input: string): number | null {
  const value = Number(String(input).replace(/[^0-9.]/g, ''));
  if (!Number.isFinite(value) || value <= 0) return null;
  return Math.round(value * 100);
}

export function centsToDollars(cents: number): number {
  return Math.round(Number(cents) || 0) / 100;
}
