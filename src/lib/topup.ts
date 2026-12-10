// Automatic lead top-up for the call list.
//
// The callable pool is every lead that can go on a call sheet today: status
// new, a phone number, a score at or above the call sheet floor, clean of the
// junk gate, and not already on today's 20 lead sheet. When that pool is at or
// below rules.topup.belowPool, the finder runs in city chunks until
// rules.topup.addLeads new callable leads exist, or rules.topup.maxMinutes have
// passed. The numbers live in config/rules.json; nothing here hardcodes them.
import { buildSheet, callFloor } from './callsheet';
import { junkReason } from './junk';
import { rulesConfig, type TopupConfig } from './rules';
import { scoreLead } from './scoring';
import type { Lead } from './types';

export interface TopupDeps {
  /** Every lead on file, as the store holds it. */
  loadLeads: () => Promise<Lead[]>;
  /** One finder chunk: search these cities, save what it finds. */
  find: (cities: string[]) => Promise<{ added: number; leads: Lead[] }>;
  /** The city list the finder walks, in order. */
  cities: string[];
  /** Today, as YYYY-MM-DD. */
  date?: string;
  /** Milliseconds clock, so a test can prove the time stop. */
  now?: () => number;
}

export interface TopupResult {
  /** True when the pool was already above the floor, so the finder never ran. */
  skipped: boolean;
  startPool: number;
  endPool: number;
  added: number;
  calls: number;
  minutes: number;
  stop: 'pool is above the floor' | 'target reached' | 'time is up' | 'no more sources';
}

export function todayKey(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

// Today's call sheet is the same fixed 20 lead sheet the Calls page builds, so
// a top-up never counts a lead that is already there.
export function callablePool(leads: Lead[], date: string, floor: number = callFloor): Lead[] {
  const onSheet = new Set(buildSheet(leads, date).slots.map((slot) => slot.leadId));
  const pool: Lead[] = [];
  for (const lead of leads) {
    if (lead.status !== 'new') continue;
    if (!lead.phone || !lead.phone.trim()) continue;
    if (onSheet.has(lead.id)) continue;
    if (junkReason(lead)) continue;
    if (scoreLead(lead).score < floor) continue;
    pool.push(lead);
  }
  return pool;
}

// A chunk is a few cities at a time, so one missing city cannot use the whole
// window and each chunk leaves its leads on disk before the next starts.
const CHUNK_CITIES = 2;

export async function topUpLeads(deps: TopupDeps, cfg: TopupConfig = rulesConfig.topup): Promise<TopupResult> {
  const now = deps.now ?? Date.now;
  const date = deps.date ?? todayKey(new Date(now()));
  const startedAt = now();
  const deadline = startedAt + cfg.maxMinutes * 60_000;

  let leads = await deps.loadLeads();
  const startPool = callablePool(leads, date).length;
  if (startPool > cfg.belowPool) {
    return { skipped: true, startPool, endPool: startPool, added: 0, calls: 0, minutes: 0, stop: 'pool is above the floor' };
  }

  let added = 0;
  let calls = 0;
  let stop: TopupResult['stop'] = 'target reached';
  // One full pass over the city list with nothing new means the sources are
  // done for today: the finder caches every answer, so a second pass is a
  // repeat of the same questions.
  let dryCalls = 0;
  let cursor = 0;

  while (added < cfg.addLeads) {
    if (now() >= deadline) {
      stop = 'time is up';
      break;
    }
    if (!deps.cities.length) {
      stop = 'no more sources';
      break;
    }
    const cities: string[] = [];
    for (let i = 0; i < CHUNK_CITIES && i < deps.cities.length; i += 1) {
      cities.push(deps.cities[cursor % deps.cities.length]);
      cursor += 1;
    }
    calls += 1;
    const run = await deps.find(cities);
    if (Array.isArray(run.leads)) leads = run.leads;
    else leads = await deps.loadLeads();
    const pool = callablePool(leads, date).length;
    const next = Math.max(pool - startPool, 0);
    if (next > added) {
      added = next;
      dryCalls = 0;
    } else {
      dryCalls += 1;
      if (dryCalls >= Math.ceil(deps.cities.length / CHUNK_CITIES)) {
        stop = 'no more sources';
        break;
      }
    }
  }

  const endPool = callablePool(leads, date).length;
  return {
    skipped: false,
    startPool,
    endPool,
    added: Math.max(endPool - startPool, 0),
    calls,
    minutes: Math.round(((now() - startedAt) / 60_000) * 10) / 10,
    stop,
  };
}
