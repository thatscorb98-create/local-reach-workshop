import { leadsConfig, rulesConfig } from './rules';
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
}

const DAY_MS = 86_400_000;

function dayNumber(date: Date): number {
  return Math.floor(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) / DAY_MS);
}

// Markets rotate by day so one day mixes countries. Each market gets a rotating
// city and a rotating set of category phrases.
export function dayPlan(date = new Date(), maxQueries = leadsConfig.maxQueriesPerRun): SearchPlan[] {
  const markets = leadsConfig.markets;
  if (!markets.length) return [];
  const day = dayNumber(date);
  const perDay = Math.max(1, Math.min(rulesConfig.markets.perDay, markets.length));
  const perMarket = Math.max(1, Math.ceil(maxQueries / perDay));
  const plans: SearchPlan[] = [];

  for (let m = 0; m < perDay && plans.length < maxQueries; m++) {
    const market = markets[(day * perDay + m) % markets.length];
    const cities = market.regions.flatMap((r) => r.cities.map((city) => ({ city, region: r.name })));
    if (!cities.length) continue;
    for (let i = 0; i < perMarket && plans.length < maxQueries; i++) {
      const spot = cities[(day + i * 3 + m) % cities.length];
      const catIndex = (day + m * 5 + i) % leadsConfig.categories.length;
      const category = leadsConfig.categories[catIndex];
      if (!category?.queries.length) continue;
      const phrase = category.queries[(day + i) % category.queries.length];
      plans.push({
        query: `${phrase} in ${spot.city}, ${market.country}`,
        category: category.label,
        categoryId: category.id,
        marketCode: market.code,
        country: market.country,
        currency: market.currency,
        region: spot.region,
        city: spot.city,
      });
    }
  }
  return plans;
}

export function marketsToday(date = new Date()): string[] {
  return [...new Set(dayPlan(date).map((p) => p.country))];
}
