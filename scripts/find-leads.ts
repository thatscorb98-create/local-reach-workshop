#!/usr/bin/env node
// Real lead finder: web search -> one-business filter -> facts only ->
// the leads store (Supabase table, or data/leads.json).
//
//   npm run find:leads
//   npm run find:leads -- --dry-run     print the plan, no network call
//   npm run find:leads -- --limit 12    fewer searches
//   npm run find:leads -- --provider ddg  force one provider (debugging)
//
// The work itself lives in scripts/lib/finder.ts, so the automatic top-up
// (scripts/topup-leads.ts) runs the same code without shelling out.
//
// Safe to re-run: leads merge by name + city, own domain and phone, and send
// state is never touched. Markets rotate by day (config/leads.json), and every
// quality rule lives in config/rules.json.
import { loadEnv } from './lib/env.mjs';
import { storageName } from './lib/leadsStore.mjs';
import { leadsConfig, rulesConfig } from '../src/lib/rules';
import { dayPlan } from '../src/lib/markets';
import { blockedProviders } from './lib/search';
import { runFinder } from './lib/finder';
import { tradeGroupFor } from '../src/lib/variety';

await loadEnv();

const flags = new Set(process.argv.slice(2));
const dryRun = flags.has('--dry-run');
const limitIdx = process.argv.indexOf('--limit');
const limitOverride = limitIdx >= 0 ? Number(process.argv[limitIdx + 1]) : null;
// A run must finish inside the 5 minute cron limit. --max-queries caps the cities
// and searches of one run, and each city is saved as it finishes, so a later run
// continues where this one stopped.
const maxQueriesIdx = process.argv.indexOf('--max-queries');
const maxQueries = maxQueriesIdx >= 0 ? Number(process.argv[maxQueriesIdx + 1]) || 0 : 0;
const tradesIdx = process.argv.indexOf('--trades');
const onlyTrades = (tradesIdx >= 0 ? (process.argv[tradesIdx + 1] ?? '') : '')
  .split(',')
  .map((t) => t.trim())
  .filter(Boolean);
const citiesIdx = process.argv.indexOf('--cities');
const onlyCities = (citiesIdx >= 0 ? (process.argv[citiesIdx + 1] ?? '') : '')
  .split(',')
  .map((c) => c.trim().toLowerCase())
  .filter(Boolean);

if (dryRun) {
  const now = new Date();
  const budget = maxQueries || limitOverride || leadsConfig.maxQueriesPerRun;
  const all = dayPlan(now, onlyTrades.length ? leadsConfig.maxQueriesPerRun * 4 : budget);
  const planned = all
    .filter((p) => !onlyTrades.length || onlyTrades.includes(p.categoryId))
    .filter((p) => !onlyCities.length || onlyCities.includes(p.city.toLowerCase()));
  const countries = [...new Set(planned.map((p) => p.country))];
  const target = Number((leadsConfig as unknown as { minLeadsPerRun?: number }).minLeadsPerRun ?? 0);
  console.log(`Dry run: ${planned.length} searches across ${countries.join(', ')} only. Daily target: ${target} new US leads. Providers, in order: ${rulesConfig.search.order.join(', ')}. No key needed. No network call, no file write.${maxQueries ? ` Capped at ${maxQueries} queries for one run.` : ''}\n`);
  for (const p of planned) console.log(`  [${p.category}] ${p.query}`);
  console.log(`\nStorage: ${storageName()}. Output: ${leadsConfig.output}.`);
  console.log(`Quality rules: config/rules.json (list articles, directories, chains, franchises, lead-gen pages are rejected).`);
  process.exit(0);
}

const run = await runFinder({ maxQueries, onlyTrades, onlyCities });
const { leads, facts, added: newLeads, rejected, providers, plannedCountries } = run;

if (facts === 0) {
  const rejectedTotal = [...rejected.values()].reduce((a, b) => a + b, 0);
  if (rejectedTotal) {
    console.error('\nWhy nothing was kept:');
    for (const [reason, count] of [...rejected.entries()].sort((a, b) => b[1] - a[1])) {
      console.error(`  ${String(count).padStart(3)}  ${reason}`);
    }
  }
  console.error('\nNo business facts were kept, so the leads file was not changed.');
  if (providers.size) console.error(`Providers that answered: ${[...providers.keys()].join(', ')}.`);
  process.exit(1);
}

const names = leadsConfig.markets.map((m) => m.country).join(', ');
const target = Number((leadsConfig as unknown as { minLeadsPerRun?: number }).minLeadsPerRun ?? 0);
// The one report the owner asked for: kept, and of those email-ready, by trade.
const byTrade = new Map<string, { kept: number; email: number; form: number }>();
for (const l of leads) {
  const group = tradeGroupFor(l);
  const row = byTrade.get(group) ?? { kept: 0, email: 0, form: 0 };
  row.kept += 1;
  if (l.email?.trim()) row.email += 1;
  if (l.contactForm) row.form += 1;
  byTrade.set(group, row);
}
console.log('\nPer trade group: kept · email-ready · email · form');
for (const [group, row] of [...byTrade.entries()].sort((a, b) => b[1].kept - a[1].kept)) {
  console.log(`  ${group.padEnd(9)} ${String(row.kept).padStart(4)} · ${String(row.email + row.form).padStart(3)} · ${String(row.email).padStart(3)} · ${String(row.form).padStart(3)}`);
}
console.log(`\n${facts} business facts kept · ${newLeads} new leads · ${leads.length} total`);
if (target > 0) {
  const countries = [...new Set(leads.map((l) => l.countryCode ?? ''))].filter(Boolean);
  console.log(`New US leads: ${newLeads} of the daily target ${target}.`);
  if (newLeads < target) console.log(`Below the daily target. ${run.shortLine}`);
  const foreign = countries.filter((c) => c !== 'US');
  if (foreign.length) console.log(`Leads outside the US in the file (kept from an older run): ${foreign.join(', ')}.`);
}
console.log(`Found by: Nominatim ${newLeads} leads (${run.asked} asked, ${run.cached} cached, ${run.pages} pages)${providers.size ? ` · ${[...providers.keys()].join(', ')}` : ''}.`);
if (Object.keys(run.byGroup).length) {
  const groups = Object.keys(run.byGroup);
  console.log(`Nominatim new leads by trade group: ${groups.map((g) => `${g} ${run.byGroup[g] ?? 0}`).join(' · ')}.`);
}
if (run.shortLine) console.log(run.shortLine);
const blockedNow = blockedProviders();
if (blockedNow.length) console.log(`Blocked this run (no further requests): ${blockedNow.join(', ')}.`);
console.log(`Rejected ${[...rejected.values()].reduce((a, b) => a + b, 0)} results as not a single business:`);
for (const [reason, count] of [...rejected.entries()].sort((a, b) => b[1] - a[1])) console.log(`  ${String(count).padStart(3)}  ${reason}`);
console.log(`Article signals: ${run.signalSearches} searched this run · ${run.pendingSignals} waiting for a name search.`);
console.log(`Markets this run: ${plannedCountries.join(', ')}. Rotating markets: ${names}.`);
console.log(`Saved to ${run.storage === 'supabase' ? 'Supabase leads table' : leadsConfig.output} at ${run.savedAt}.`);
console.log('Next: npm run enrich, then npm run send:batch. Re-running is safe.');
