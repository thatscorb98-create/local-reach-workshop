import { rulesConfig } from './rules';
import { scoreLead } from './scoring';
import type { Lead, ScoredLead, SheetEvent, SheetSlot, SheetState } from './types';

const sheetRules = rulesConfig.callSheet;

function callReady(lead: Lead): boolean {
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
  const warm = ready.filter((s) => s.result.score >= sheetRules.warmMin && s.result.score < sheetRules.hotMin);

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
      return lead ? { lead, result: scoreLead(lead) } : null;
    })
    .filter((s): s is ScoredLead => Boolean(s));
}

export function sheetQueue(leads: Lead[], sheet: SheetState | undefined): ScoredLead[] {
  const on = new Set(sheet?.slots.map((s) => s.leadId) ?? []);
  return scoredLeads(leads)
    .filter((s) => callReady(s.lead) && !on.has(s.lead.id))
    .filter((s) => s.result.score >= sheetRules.warmMin)
    .sort(byScoreDesc);
}

export function sheetShortMessage(sheet: SheetState | undefined): string | null {
  if (!sheet?.short) return null;
  return `The sheet is short: only ${sheet.slots.length} leads have a phone and a score of ${sheetRules.warmMin} or more. The rest of today's calls do not exist yet.`;
}

export function hotCount(sheet: SheetState | undefined): number {
  return sheet?.slots.filter((s) => s.kind === 'hot').length ?? 0;
}
