import { leadsConfig, rulesConfig } from './rules';
import { scoreLead } from './scoring';
import { callScript } from './batches';
import { siteBrokenKnown } from './observation';
import { junkReason } from './junk';
import type { Lead, ScoredLead, SheetEvent, SheetSlot, SheetState } from './types';

const sheetRules = rulesConfig.callSheet;
// A call has no deliverability risk, so the sheet fills from 50 up. The 65 bar
// stays for email, where a poor address costs the domain.
export const callFloor = Math.min(50, sheetRules.warmMin);
// Ohio first. Other states only fill the sheet when Ohio cannot. The set is
// built on use, not at module load, so a circular import cannot empty it.
function ohioSet(): Set<string> {
  const markets = (leadsConfig as unknown as { markets?: { regions?: { state?: string; cities?: string[] }[] }[] }).markets ?? [];
  return new Set(
    markets
      .flatMap((m) => m.regions ?? [])
      .filter((r) => r.state === 'OH')
      .flatMap((r) => (r.cities ?? []).map((c) => c.toLowerCase())),
  );
}

export function isOhio(lead: Lead): boolean {
  // The stored place is "Cleveland, OH", so compare the city and the state code.
  const parts = String(lead.neighborhood ?? '').split(',').map((p) => p.trim().toLowerCase());
  if (parts.length > 1 && parts[parts.length - 1] === 'oh') return true;
  return parts.length > 0 && ohioSet().has(parts[0]);
}

function callReady(lead: Lead): boolean {
  if (junkReason(lead)) return false;
  if (!lead.phone || !lead.phone.trim()) return false;
  if (lead.doNotContact || lead.status === 'opted_out' || lead.status === 'replied' || lead.status === 'bounced') return false;
  return true;
}

function byScoreDesc(a: ScoredLead, b: ScoredLead): number {
  return b.result.score - a.result.score;
}

export function scoredLeads(leads: Lead[]): ScoredLead[] {
  return leads.map((lead) => ({ lead, result: scoreLead(lead) }));
}

function slotFor(lead: Lead, score: number, at: string): SheetSlot {
  return { leadId: lead.id, score, kind: score >= sheetRules.hotMin ? 'hot' : 'warm', at };
}

function fillEvent(lead: Lead, score: number, at: string): SheetEvent {
  return {
    at,
    kind: 'fill',
    inId: lead.id,
    inBusiness: lead.business,
    inScore: score,
    reason: `Filled by score: ${score} (${score >= sheetRules.hotMin ? 'hot' : 'warm'}).`,
  };
}

// Builds today's fixed sheet. Slots already on the sheet never move by score,
// only by a tick or a logged swap. Warm leads only fill the empty places.
export function buildSheet(leads: Lead[], date: string, previous?: SheetState, now = new Date()): SheetState {
  const at = now.toISOString();
  const ready = scoredLeads(leads).filter((s) => callReady(s.lead)).sort(byScoreDesc);
  const hot = ready.filter((s) => s.result.score >= sheetRules.hotMin);
  const warm = ready.filter((s) => s.result.score >= callFloor && s.result.score < sheetRules.hotMin);

  const kept = previous && previous.date === date ? previous : undefined;
  const slots: SheetSlot[] = kept ? kept.slots.filter((slot) => leads.some((l) => l.id === slot.leadId)).slice(0, sheetRules.size) : [];
  const events: SheetEvent[] = kept ? [...(kept.events ?? [])] : [];

  if (!kept) {
    for (const s of [...hot, ...warm]) {
      if (slots.length >= sheetRules.size) break;
      slots.push(slotFor(s.lead, s.result.score, at));
      events.push(fillEvent(s.lead, s.result.score, at));
    }
  } else {
    // A queued lead can take the lowest slot when it scores 10+ points higher.
    const queue = ready.filter((s) => !slots.some((slot) => slot.leadId === s.lead.id));
    for (const candidate of queue.sort(byScoreDesc)) {
      if (slots.length < sheetRules.size) {
        slots.push(slotFor(candidate.lead, candidate.result.score, at));
        events.push(fillEvent(candidate.lead, candidate.result.score, at));
        continue;
      }
      const lowestIndex = slots.reduce((low, slot, index) => (slot.score < slots[low].score ? index : low), 0);
      const lowest = slots[lowestIndex];
      if (candidate.result.score < lowest.score + sheetRules.swapMargin) break;
      const outLead = leads.find((l) => l.id === lowest.leadId);
      slots.splice(lowestIndex, 1);
      slots.push(slotFor(candidate.lead, candidate.result.score, at));
      events.push({
        at,
        kind: 'swap',
        inId: candidate.lead.id,
        inBusiness: candidate.lead.business,
        inScore: candidate.result.score,
        outId: lowest.leadId,
        outBusiness: outLead?.business ?? lowest.leadId,
        outScore: lowest.score,
        reason: `${sheetRules.swapReason} ${candidate.result.score} vs ${lowest.score}.`,
      });
    }
    slots.sort((a, b) => b.score - a.score);
  }

  const sorted = slots.slice(0, sheetRules.size);
  return {
    date,
    slots: sorted,
    events,
    short: sorted.length < sheetRules.size,
    createdAt: kept?.createdAt ?? at,
  };
}

// A tick or untick changes the sheet log but never the slots.
export function logTick(sheet: SheetState, lead: Lead, score: number, done: boolean, now = new Date()): SheetState {
  return {
    ...sheet,
    events: [
      ...sheet.events,
      {
        at: now.toISOString(),
        kind: done ? 'tick' : 'untick',
        inId: lead.id,
        inBusiness: lead.business,
        inScore: score,
        reason: done ? 'Marked called.' : 'Call tick removed.',
      },
    ],
  };
}

export function sheetLeads(sheet: SheetState | undefined, leads: Lead[]): ScoredLead[] {
  if (!sheet) return [];
  return sheet.slots
    .map((slot) => {
      const lead = leads.find((l) => l.id === slot.leadId);
      // A slot filled before a row was known to be junk never reaches a person.
      return lead && !junkReason(lead) ? { lead, result: scoreLead(lead) } : null;
    })
    .filter((s): s is ScoredLead => Boolean(s));
}

export function sheetQueue(leads: Lead[], sheet: SheetState | undefined): ScoredLead[] {
  const on = new Set(sheet?.slots.map((s) => s.leadId) ?? []);
  return scoredLeads(leads)
    .filter((s) => callReady(s.lead) && !on.has(s.lead.id))
    .filter((s) => s.result.score >= callFloor)
    .sort(byScoreDesc);
}

export function sheetShortMessage(sheet: SheetState | undefined): string | null {
  if (!sheet?.short) return null;
  return `The sheet is short: only ${sheet.slots.length} leads have a phone and a score of ${callFloor} or more. The rest of today's calls do not exist yet.`;
}

export function hotCount(sheet: SheetState | undefined): number {
  return sheet?.slots.filter((s) => s.kind === 'hot').length ?? 0;
}

// ---- The owner's call list -------------------------------------------------
// One short line per call, built to read on a phone and to paste into a message.
// No emoji, no em dashes, no markdown.

function clip(text: string, max: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > 20 ? cut.slice(0, space) : cut).replace(/[.,;:]$/, '')}…`;
}

// The strongest scoring signal is the one reason to call.
function reasonFor(lead: Lead): string {
  const signals = [...scoreLead(lead).signals].sort((a, b) => b.points - a.points);
  // A fault taken from a failed check is never the reason to call.
  const proven = signals.filter((s) => !/does not load/i.test(s.why) || siteBrokenKnown(lead));
  const signal = proven[0];
  return signal ? clip(signal.why, 62) : 'No single reason on record.';
}

function firstSentence(lead: Lead): string {
  const script = callScript(lead).split('\n')[0] ?? '';
  return clip(script.split(/(?<=[.!?])\s/)[0] ?? script, 70);
}

interface CallLine {
  n: number;
  name: string;
  phone: string;
  area: string;
  reason: string;
  first: string;
}

function callLines(sheet: SheetState | undefined, leads: Lead[]): CallLine[] {
  const all = sheetLeads(sheet, leads).filter(({ lead }) => Boolean(lead.phone?.trim()));
  // Ohio first, best score first inside each state group.
  const ohio = all.filter(({ lead }) => isOhio(lead));
  const rest = all.filter(({ lead }) => !isOhio(lead));
  return [...ohio, ...rest]
    .slice(0, sheetRules.size)
    .map(({ lead }, index) => ({
      n: index + 1,
      name: lead.business,
      phone: String(lead.phone).trim(),
      area: clip(lead.neighborhood || lead.category, 28),
      reason: reasonFor(lead),
      first: firstSentence(lead),
    }));
}

// Plain text: one line per call, at most 20 lines, no title line.
export function callSheetText(sheet: SheetState | undefined, leads: Lead[], date?: string): string {
  void date;
  return callLines(sheet, leads)
    .map((l) => `${l.n}. ${l.name} - ${l.phone} - ${l.area} - ${l.reason} - "${l.first}"`)
    .join('\n');
}

function csvCell(value: string | number): string {
  const text = String(value);
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

// CSV for a spreadsheet, one row per call.
export function callSheetCsv(sheet: SheetState | undefined, leads: Lead[], date?: string): string {
  void date;
  const header = 'n,name,phone,area,reason,first_line';
  const rows = callLines(sheet, leads).map((l) => [l.n, l.name, l.phone, l.area, l.reason, l.first].map(csvCell).join(','));
  return [header, ...rows].join('\n');
}
