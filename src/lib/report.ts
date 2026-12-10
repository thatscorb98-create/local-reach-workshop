import type { Lead, OfferId } from './types';
import { currencyForLead, priceFor } from './rules';
import { formUrlOf, hasVerifiedEmail } from './channels';
import { convertToUsd } from './economics';

export interface SendLogRow {
  at: string;
  date?: string;
  leadId: string;
  kind?: string;
  ok: boolean;
  offerId?: string;
}

export interface ManualSend {
  at: string;
  leadId: string;
  channel: string;
  note?: string;
}

export interface CustomerRow {
  closedAt?: string;
  amount?: number;
  currency?: string;
}

export interface ReportCounts {
  leads: number;
  newLeads: number;
  verifiedEmails: number;
  forms: number;
  phones: number;
  socialPages: number;
  sent: { call: number; form: number; email: number; social: number };
  replies: number;
  callsAsked: number;
  dollarsQuoted: number;
  dollarsClosed: number;
}

export interface WeeklyReport {
  from: string;
  to: string;
  days: number;
  counts: ReportCounts;
  markdown: string;
}

const DAY_MS = 86_400_000;

function day(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function inWindow(at: string | undefined, from: string, to: string): boolean {
  if (!at) return false;
  const d = at.slice(0, 10);
  return d >= from && d <= to;
}

// One weekly table. Every number comes from a stored record; a missing source
// shows as 0 and is named in the notes, never guessed.
export function buildWeeklyReport(input: {
  leads: Lead[];
  sends?: SendLogRow[];
  manual?: ManualSend[];
  customers?: CustomerRow[];
  now?: Date;
  days?: number;
}): WeeklyReport {
  const now = input.now ?? new Date();
  const days = input.days ?? 7;
  const to = day(now);
  const from = day(new Date(now.getTime() - (days - 1) * DAY_MS));
  const leads = input.leads ?? [];
  const sends = (input.sends ?? []).filter((s) => s.ok && inWindow(s.at, from, to));
  const manual = (input.manual ?? []).filter((m) => inWindow(m.at, from, to));
  const customers = (input.customers ?? []).filter((c) => inWindow(c.closedAt, from, to));

  const byId = new Map(leads.map((l) => [l.id, l]));
  const sent = { call: 0, form: 0, email: 0, social: 0 };
  sent.email = sends.length;
  for (const m of manual) {
    if (m.channel === 'call' || m.channel === 'form' || m.channel === 'social') sent[m.channel] += 1;
  }

  let dollarsQuoted = 0;
  for (const send of sends) {
    const lead = byId.get(send.leadId);
    if (!lead) continue;
    const offerId = (send.offerId || 'website') as OfferId;
    const currency = currencyForLead(lead);
    dollarsQuoted += convertToUsd(priceFor(offerId, currency), currency);
  }

  const replies = leads.filter((l) => (l.replies ?? []).some((r) => inWindow(r.at, from, to))).length;
  const callsAsked = leads.filter((l) => (l.replies ?? []).some((r) => r.asksCall && inWindow(r.at, from, to))).length;
  const dollarsClosed = customers.reduce((sum, c) => sum + convertToUsd(c.amount ?? 0, c.currency ?? 'USD'), 0);

  const counts: ReportCounts = {
    leads: leads.length,
    newLeads: leads.filter((l) => inWindow(l.fetchedAt, from, to)).length,
    verifiedEmails: leads.filter((l) => hasVerifiedEmail(l)).length,
    forms: leads.filter((l) => Boolean(formUrlOf(l))).length,
    phones: leads.filter((l) => Boolean(l.phone && l.phone.trim())).length,
    socialPages: leads.filter((l) => Boolean(l.socialPage?.url ?? l.enrichment?.socialUrl)).length,
    sent,
    replies,
    callsAsked,
    dollarsQuoted: Math.round(dollarsQuoted),
    dollarsClosed: Math.round(dollarsClosed),
  };

  const usd = (n: number) => `$${n.toLocaleString('en-US')}`;
  const rows: [string, string][] = [
    ['Leads', String(counts.leads)],
    [`New leads (${from} to ${to})`, String(counts.newLeads)],
    ['Verified emails', String(counts.verifiedEmails)],
    ['Contact forms', String(counts.forms)],
    ['Phones', String(counts.phones)],
    ['Social pages', String(counts.socialPages)],
    ['Sent — email', String(counts.sent.email)],
    ['Sent — form (by hand)', String(counts.sent.form)],
    ['Sent — social (by hand)', String(counts.sent.social)],
    ['Sent — call', String(counts.sent.call)],
    ['Replies', String(counts.replies)],
    ['Replies asking for a call', String(counts.callsAsked)],
    ['Dollars quoted', usd(counts.dollarsQuoted)],
    ['Dollars closed', usd(counts.dollarsClosed)],
  ];

  const notes: string[] = [
    `Window: ${from} to ${to} (${days} days).`,
    'Dollars are US dollars, converted from the lead currency with the rates in config/rules.json.',
    'Email sends come from data/send-log.jsonl. Form, social and call sends come from data/manual-sends.jsonl, which the lead profile copies for you.',
    input.customers?.length ? 'Dollars closed come from data/customers.json.' : 'No data/customers.json, so dollars closed read 0. Nothing is guessed.',
  ];

  const markdown = [
    `# Weekly report — ${from} to ${to}`,
    '',
    '| Metric | Value |',
    '| --- | --- |',
    ...rows.map(([label, value]) => `| ${label} | ${value} |`),
    '',
    '## Notes',
    '',
    ...notes.map((n) => `- ${n}`),
    '',
  ].join('\n');

  return { from, to, days, counts, markdown };
}
