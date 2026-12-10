import { leadsConfig } from './rules';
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
// most of the day, then two cities from the other blocks. The home city is
// searched every day. The rest of the window moves with the day number, so the
// same city is not searched every day and never twice in one run. Each city gets
// two rotating trades and every query pattern.
const PRIMARY_SLOTS = 4;
const OTHER_SLOTS = 2;
const CATEGORIES_PER_CITY = 2;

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

  const categories = leadsConfig.categories;
  const plans: SearchPlan[] = [];
  let cursor = categories.length ? day % categories.length : 0;

  for (const row of window) {
    const chosen: typeof categories = [];
    for (let k = 0; k < CATEGORIES_PER_CITY && categories.length; k++) {
      const category = categories[(cursor + k) % categories.length];
      if (category?.queries.length && !chosen.some((c) => c.id === category.id)) chosen.push(category);
    }
    cursor += CATEGORIES_PER_CITY;
    for (const category of chosen) {
      const trade = category.queries[(day + plans.length) % category.queries.length];
      for (const pattern of patterns) {
        if (plans.length >= maxQueries) return plans;
        plans.push({
          query: fill(pattern, trade, row),
          category: category.label,
          categoryId: category.id,
          marketCode: market?.code ?? 'US',
          country: market?.country ?? 'United States',
          currency: 'USD',
          region: row.region,
          city: row.city,
          state: row.state,
        });
      }
    }
  }
  return plans;
}

export function marketsToday(date = new Date()): string[] {
  return [...new Set(dayPlan(date).map((p) => p.country))];
}
