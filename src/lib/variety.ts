// Variety that comes from config, not from chance.
//
// Every trade group has at least three openings, at least three offers (each one
// priced from config/offers.json) and three asks. The pick is deterministic:
// the trade group comes from the category, the lead facts decide which
// observations are true, and a seven day rotation keeps two emails in the same
// group apart in opening, offer, observation, ask and subject.
import emailJson from '../../config/email.json';
import offersJson from '../../config/offers.json';
import { holdReason, observationMenu, type Observation } from './observation';
import type { DraftVariety, EmailConfig, EmailDraft, Lead, OfferId } from './types';

export interface Variety {
  group: string;
  opening: string;
  offer: string;
  ask: string;
  observation: string;
}

export interface VarietyUse extends Variety {
  at: string;
  subject?: string;
}

interface VarietyConfig {
  weekDays: number;
  observations: string[];
  asks: Record<string, string>;
  subjects: string[];
  offers: Record<string, string>;
  // Each observation type lists the offers that answer it. The rotation picks
  // only inside that list. An empty list means no draft is written.
  observationOffers: Record<string, string[]>;
  groups: Record<string, { label: string; categories: string[]; openings: { id: string; text: string }[]; offers: string[] }>;
}

export interface VarietyPick {
  variety: Variety;
  openingText: string;
  askText: string;
  offerId: OfferId;
  observation: Observation;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function varietyConfig(): VarietyConfig {
  return (emailJson as unknown as { variety: VarietyConfig }).variety;
}

export function varietyReady(): boolean {
  return Boolean(varietyConfig()?.groups);
}

function hash(text: string): number {
  let h = 0;
  for (let i = 0; i < text.length; i += 1) h = (h * 31 + text.charCodeAt(i)) | 0;
  return Math.abs(h);
}

// The trade group of a lead, from its category. The longest matching word wins,
// so "pet grooming" and "groomer" both land in the pet group. A category that
// matches no group returns '' — it never falls back to another trade.
export function tradeGroupFor(lead: Lead): string {
  const cfg = varietyConfig();
  const category = String(lead.category ?? '').toLowerCase();
  let best = '';
  let bestLength = 0;
  for (const [id, group] of Object.entries(cfg.groups)) {
    for (const word of group.categories) {
      const needle = word.toLowerCase().trim();
      if (needle && category.includes(needle) && needle.length > bestLength) {
        best = id;
        bestLength = needle.length;
      }
    }
  }
  return best;
}

// The offers that answer one observation, from config. Empty when none does.
export function offersForObservation(observationId: string): string[] {
  return varietyConfig()?.observationOffers?.[observationId] ?? [];
}

// Every variety use of a group in the last seven days, taken from the leads that
// were emailed (the send marks lastSentAt and stores the variety used).
export function recentUses(leads: Lead[], now = new Date()): VarietyUse[] {
  const cfg = varietyConfig();
  const window = cfg.weekDays * DAY_MS;
  const out: VarietyUse[] = [];
  for (const lead of leads) {
    if (!lead.variety) continue;
    const at = lead.lastSentAt ?? lead.contactedAt;
    if (!at) continue;
    const time = Date.parse(at);
    if (!Number.isFinite(time) || now.getTime() - time > window) continue;
    out.push({ ...lead.variety, at, subject: lead.lastSubject });
  }
  return out;
}

function pickId(pool: string[], used: string[], seed: string): string {
  const free = pool.filter((id) => !used.includes(id));
  const choices = free.length ? free : pool;
  return choices[hash(seed) % choices.length];
}

// One deterministic, rule-following pick for one lead.
export function pickVariety(lead: Lead, recent: VarietyUse[] = [], manyUnanswered = 3): VarietyPick | null {
  if (!varietyReady()) return null;
  const cfg = varietyConfig();
  const group = tradeGroupFor(lead);
  const def = cfg.groups[group];
  if (!def) return null;
  const menu = observationMenu(lead, manyUnanswered);
  if (!menu.length) return null;

  const used = recent.filter((use) => use.group === group);
  const seed = `${group}|${lead.id}`;

  const openingId = pickId(def.openings.map((o) => o.id), used.map((u) => u.opening), `${seed}|opening`);
  const askId = pickId(Object.keys(cfg.asks), used.map((u) => u.ask), `${seed}|ask`);
  const observationId = pickId(
    menu.map((o) => o.id),
    used.map((u) => u.observation),
    `${seed}|observation`,
  );
  const observation = menu.find((o) => o.id === observationId) ?? menu[0];

  // The offer must answer the observation. Only config-approved offers are in
  // the pool, so a logo set can never answer missing opening hours.
  const allowed = def.offers.filter((id) => offersForObservation(observation.id).includes(id));
  if (!allowed.length) return null;
  const offerId = pickId(allowed, used.map((u) => u.offer), `${seed}|offer`);

  const opening = def.openings.find((o) => o.id === openingId) ?? def.openings[0];
  return {
    variety: { group, opening: opening.id, offer: offerId, ask: askId, observation: observation.id },
    openingText: opening.text,
    askText: cfg.asks[askId],
    offerId: offerId as OfferId,
    observation,
  };
}

// How many finished combinations the config allows, per group and in total.
export function varietyCombinations(): { perGroup: Record<string, number>; total: number } {
  const cfg = varietyConfig();
  const observations = cfg.observations.length;
  const perGroup: Record<string, number> = {};
  let total = 0;
  for (const [id, group] of Object.entries(cfg.groups)) {
    const count = group.openings.length * group.offers.length * Object.keys(cfg.asks).length * observations;
    perGroup[id] = count;
    total += count;
  }
  return { perGroup, total };
}

export function allowedOffers(lead: Lead): string[] {
  const cfg = varietyConfig();
  const group = cfg.groups[tradeGroupFor(lead)];
  // No group means no offer at all: the lead gets no email.
  return group ? group.offers : [];
}

// Why no draft can be written for this lead, in plain words. Used when the
// builder returns null, so the batch and the site can say the reason.
export function noDraftReason(lead: Lead, manyUnanswered = 3): string {
  const group = tradeGroupFor(lead);
  if (!group) {
    return `The category "${lead.category}" matches no trade group. No demo, no offer and no email.`;
  }
  const menu = observationMenu(lead, manyUnanswered);
  if (!menu.length) return holdReason(lead, manyUnanswered);
  const def = varietyConfig().groups[group];
  const answered = menu.filter((o) => def.offers.some((id) => offersForObservation(o.id).includes(id)));
  if (!answered.length) {
    const ids = [...new Set(menu.map((o) => o.id))].join(', ');
    return `No offer in the ${group} group answers the observation (${ids}), so no email is written.`;
  }
  return `No answer worked out for this lead in the ${group} group.`;
}

function offersConfigIds(): string[] {
  return offersJson.offers.map((o) => o.id);
}

// The new strict check across a batch: two drafts in the same trade group must
// differ in opening, observation and ask, and no subject line may repeat in the
// same group inside the seven day window.
export function varietyIssues(
  rows: { lead: Lead; draft: EmailDraft | null }[],
  now = new Date(),
  history: Lead[] = [],
): string[] {
  const cfg = varietyConfig();
  if (!cfg) return [];
  const issues: string[] = [];
  const window = cfg.weekDays * DAY_MS;
  const grouped = new Map<string, { lead: Lead; draft: EmailDraft }[]>();

  for (const row of rows) {
    if (!row.draft) continue;
    const group = row.draft.variety?.group ?? tradeGroupFor(row.lead);
    const list = grouped.get(group) ?? [];
    list.push({ lead: row.lead, draft: row.draft });
    grouped.set(group, list);
  }

  for (const [group, list] of grouped) {
    for (let i = 0; i < list.length; i += 1) {
      for (let j = i + 1; j < list.length; j += 1) {
        const a = list[i];
        const b = list[j];
        const va = a.draft.variety;
        const vb = b.draft.variety;
        if (va && vb) {
          if (va.opening === vb.opening) issues.push(`${group}: ${a.lead.business} and ${b.lead.business} share an opening.`);
          if (va.observation === vb.observation) issues.push(`${group}: ${a.lead.business} and ${b.lead.business} share an observation.`);
          if (va.ask === vb.ask) issues.push(`${group}: ${a.lead.business} and ${b.lead.business} share an ask.`);
        }
        if (a.draft.subject.toLowerCase() === b.draft.subject.toLowerCase()) {
          issues.push(`${group}: ${a.lead.business} and ${b.lead.business} share a subject line.`);
        }
      }
    }

    // The same subject to the same group inside the window.
    for (const { lead: rowLead, draft } of list) {
      for (const h of history) {
        if (h.id === rowLead.id) continue;
        const hGroup = h.variety?.group ?? tradeGroupFor(h);
        if (hGroup !== group) continue;
        const at = h.lastSentAt ?? h.contactedAt;
        if (!at) continue;
        const time = Date.parse(at);
        if (!Number.isFinite(time) || now.getTime() - time > window) continue;
        if (h.lastSubject && h.lastSubject.toLowerCase() === draft.subject.toLowerCase()) {
          issues.push(`${group}: the subject "${draft.subject}" already went to ${h.business} this week.`);
        }
      }
    }
  }
  return issues;
}

// One draft against the seven day history of its group. The batch calls this
// before it sends, so a used opening, offer, observation or ask holds the mail.
export function varietyConflict(variety: DraftVariety | undefined, recent: VarietyUse[]): string[] {
  if (!variety || !varietyConfig()) return [];
  const out: string[] = [];
  for (const use of recent) {
    if (use.group !== variety.group) continue;
    if (use.opening === variety.opening) out.push('opening used in this trade group this week');
    if (use.offer === variety.offer) out.push('offer used in this trade group this week');
    if (use.observation === variety.observation) out.push('observation used in this trade group this week');
    if (use.ask === variety.ask) out.push('ask used in this trade group this week');
  }
  return out;
}

// Convenience for the tests and the sample writer: the config the engine uses.
export function varietyEmailConfig(): EmailConfig {
  return emailJson as unknown as EmailConfig;
}
