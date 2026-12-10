#!/usr/bin/env node
// Map top-up: OpenStreetMap lists real local businesses with a phone and often a
// website, and needs no key. This script adds those businesses to the same file
// the finder writes, for the cities the day plan names.
//
//   npm run find:osm
//   npm run find:osm -- --limit 3     fewer cities
import { loadEnv } from './lib/env.mjs';
import { loadLeads, saveLeads, storageName } from './lib/leadsStore.mjs';
import { assertConfig, leadsConfig } from '../src/lib/rules';
import { dayPlan } from '../src/lib/markets';
import { topUpFromOsm } from './lib/osm';

await loadEnv();
assertConfig();

const limitIdx = process.argv.indexOf('--limit');
const limitOverride = limitIdx >= 0 ? Number(process.argv[limitIdx + 1]) : null;
const target = Number((leadsConfig as unknown as { minLeadsPerRun?: number }).minLeadsPerRun ?? 20);
const now = new Date();
const nowIso = now.toISOString();

// Cities in the planned order, without repeats.
const seen = new Set<string>();
const cities = dayPlan(now, limitOverride ? limitOverride * 8 : leadsConfig.maxQueriesPerRun)
  .map((plan) => ({ city: plan.city, state: plan.state ?? '' }))
  .filter(({ city }) => {
    if (seen.has(city)) return false;
    seen.add(city);
    return true;
  });
if (limitOverride) cities.length = Math.min(cities.length, limitOverride);

const { leads: existing } = await loadLeads();
const { leads, added, cities: used, failed } = await topUpFromOsm(existing, cities, target, 0, nowIso);
if (!added) {
  console.error('No map businesses were kept, so the leads file was not changed.');
  for (const line of failed) console.error(`  ${line}`);
  process.exit(1);
}
leads.sort((a, b) => String(a.business).localeCompare(String(b.business)));
await saveLeads(leads, nowIso);
console.log(`OpenStreetMap: ${added} new US leads · ${leads.length} total · storage ${storageName()}.`);
console.log(`Cities: ${used.join(' · ')}.`);
for (const line of failed) console.warn(`  failed: ${line}`);
console.log(`Saved to ${leadsConfig.output} at ${nowIso}.`);
