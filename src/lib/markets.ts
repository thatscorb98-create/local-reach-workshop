import { leadsConfig } from './rules';
import sourcesJson from '../../config/sources.json';
import type { Currency } from './types';

export interface SearchPlan {
  query: string;
  category: string;
  categoryId: string;
  marketCode: string;
  country: string;
  currency: Currency;
  region: string;
  city: string;
  state?: string;
}

const DAY_MS = 86_400_000;

function dayNumber(date: Date): number {
  return Math.floor(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) / DAY_MS);
}

interface Row {
  city: string;
  state: string;
  region: string;
  priority: number;
}

interface MarketRow {
  code: string;
  country: string;
  currency: Currency;
  regions: { id: string; name: string; state?: string; priority?: number; cities: string[] }[];
}

function rowsByPriority(): Row[] {
  const markets = leadsConfig.markets as unknown as MarketRow[];
  const rows: Row[] = [];
  for (const market of markets) {
    for (const region of market.regions) {
      for (const city of region.cities) {
        rows.push({ city, state: region.state ?? '', region: region.name, priority: region.priority ?? 3 });
      }
    }
  }
  return rows;
}

function queryPatterns(): string[] {
  const raw = (leadsConfig as unknown as { patterns?: string[] }).patterns;
  return raw && raw.length ? raw : ['{trade} in {city}, {state}'];
}

function fill(pattern: string, trade: string, row: Row): string {
  return pattern
    .replaceAll('{trade}', trade)
    .replaceAll('{city}', row.city)
    .replaceAll('{state}', row.state)
    .replaceAll('{region}', row.region);
}

// The United States only, in priority order: the top region block (Ohio) fills
// most of the day, then two cities from the other blocks. The window moves with
// the day number, so the same city is not searched every day and never twice in
// one run. Every city gets eight searches across all trade groups. The order
// moves with the day and with the city, so food cannot eat the whole budget.
const PRIMARY_SLOTS = 4;
const OTHER_SLOTS = 2;

export function dayPlan(date = new Date(), maxQueries = leadsConfig.maxQueriesPerRun): SearchPlan[] {
  const rows = rowsByPriority();
  if (!rows.length) return [];
  const topPriority = Math.min(...rows.map((r) => r.priority));
  const primary = rows.filter((r) => r.priority === topPriority);
  const others = rows.filter((r) => r.priority !== topPriority);
  const day = dayNumber(date);
  const patterns = queryPatterns();
  const market = (leadsConfig.markets as unknown as MarketRow[])[0];

  const push = (row: Row | undefined) => {
    if (row && !window.some((w) => w.city === row.city)) window.push(row);
  };
  // The home city (the first city of the top region) is searched every day, so
  // the Cleveland desk never has a day without Cleveland. The other slots move
  // with the day number.
  const window: Row[] = [];
  const primarySlots = Math.min(PRIMARY_SLOTS, primary.length);
  push(primary[0]);
  for (let i = 1; i < primarySlots; i++) push(primary[1 + ((day * (primarySlots - 1) + i - 1) % Math.max(1, primary.length - 1))]);
  const otherSlots = Math.min(OTHER_SLOTS, others.length);
  if (otherSlots) {
    for (let i = 0; i < otherSlots; i++) push(others[(day * otherSlots + i) % others.length]);
  }

  // All trade groups in every city, in a different order each run: the day
  // number moves the start, and each city moves it again. Food cannot eat the
  // whole budget.
  const groups = (sourcesJson as unknown as { trades?: { id: string; label: string; terms: string[] }[] }).trades ?? [];
  const trades = groups.flatMap((g) => g.terms.map((term) => ({ id: g.id, label: g.label, term })));
  const plans: SearchPlan[] = [];
  if (!trades.length) return plans;

  const perCity = 8;
  window.forEach((row, cityIndex) => {
    const start = (day * 3 + cityIndex * 5) % trades.length;
    for (let k = 0; k < perCity; k += 1) {
      if (plans.length >= maxQueries) return;
      const trade = trades[(start + k) % trades.length];
      plans.push({
        query: fill(patterns[k % patterns.length], trade.term, row),
        category: trade.label,
        categoryId: trade.id,
        marketCode: market?.code ?? 'US',
        country: market?.country ?? 'United States',
        currency: 'USD',
        region: row.region,
        city: row.city,
        state: row.state,
      });
    }
  });

  return plans;
}

export function marketsToday(date = new Date()): string[] {
  return [...new Set(dayPlan(date).map((p) => p.country))];
}
