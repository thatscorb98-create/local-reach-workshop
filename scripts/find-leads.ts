#!/usr/bin/env node
// Real lead finder: web search -> one-business filter -> facts only ->
// public/data/leads.json (or the Supabase leads table).
//
//   npm run find:leads
//   npm run find:leads -- --dry-run     print the plan, no network call
//   npm run find:leads -- --limit 12    fewer searches
//   npm run find:leads -- --provider ddg  force one provider (debugging)
//
// Search goes through the provider layer in scripts/lib/search.ts: DuckDuckGo
// first, Tavily only with a key, Bing as the last no-key fallback. No key is
// needed to run. Every request is serial and spaced; a provider that blocks us
// is dropped for the rest of the run.

// Safe to re-run: leads merge by name + city, own domain and phone, and send
// state is never touched. Markets rotate by day (config/leads.json), and every
// quality rule lives in config/rules.json.
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { loadEnv, root } from './lib/env.mjs';
import { loadLeads, saveLeads, storageName } from './lib/leadsStore.mjs';
import { writeJsonAtomic } from './lib/store.mjs';
import { junkReason } from '../src/lib/junk';
import { assertConfig, leadsConfig, rulesConfig } from '../src/lib/rules';
import { isUsMarket } from '../src/lib/geo';
import sourcesJson from '../config/sources.json';
import { topUpFromNominatim, type NominatimConfig, type TradeGroup } from './lib/nominatim';
import { searchQuery, blockedProviders } from './lib/search';
import type { SearchProvider } from '../src/lib/rules';
import { dayPlan, type SearchPlan } from '../src/lib/markets';
import {
  assessCandidate,
  duplicateReason,
  cleanName,
  normalizeName,
  normalizePhone,
  isNewsTitle,
  newsBusinessName,
  isGenericTitle,
  quality,
} from './lib/leadQuality';
import type { Lead } from '../src/lib/types';
import { tradeGroupFor } from '../src/lib/variety';

await loadEnv();
assertConfig();

interface Signal {
  id: string;
  business: string;
  city: string;
  country: string;
  countryCode: string;
  category: string;
  articleUrl: string;
  articleTitle: string;
  seenAt: string;
  status: 'new' | 'searched' | 'known';
}

const signalsFile = path.join(root, 'data', 'signals.json');

async function loadSignals(): Promise<Signal[]> {
  try {
    const raw = JSON.parse(await readFile(signalsFile, 'utf8')) as Signal[];
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

async function saveSignals(signals: Signal[]) {
  await writeJsonAtomic(signalsFile, signals);
}

const flags = new Set(process.argv.slice(2));
const dryRun = flags.has('--dry-run');
const limitIdx = process.argv.indexOf('--limit');
const limitOverride = limitIdx >= 0 ? Number(process.argv[limitIdx + 1]) : null;
// A run must finish inside the 5 minute cron limit. --max-queries caps the cities
// and searches of one run, and each city is saved as it finishes, so a later run
// continues where this one stopped.
const maxQueriesIdx = process.argv.indexOf('--max-queries');
const maxQueries = maxQueriesIdx >= 0 ? Number(process.argv[maxQueriesIdx + 1]) || 0 : 0;
const providerIdx = process.argv.indexOf('--provider');
const onlyProvider = providerIdx >= 0 ? (process.argv[providerIdx + 1] as SearchProvider) : undefined;
// Which sources are on. Nominatim is the main source. The search layer and the
// directory and Overpass boxes answered a block to this machine, so they stay in
// config but switched off.
const sourcesConfig = sourcesJson as unknown as {
  nominatim: NominatimConfig & { enabled: boolean };
  trades: TradeGroup[];
  search?: { enabled: boolean; note?: string };
  directory?: { enabled: boolean; note?: string };
  overpass?: { enabled: boolean; note?: string };
  photon?: { enabled: boolean; note?: string };
  cityAliases: Record<string, string[]>;
};
const searchOn = sourcesConfig.search?.enabled !== false;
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
const now = new Date();
const budget = maxQueries || limitOverride || leadsConfig.maxQueriesPerRun;
const all = dayPlan(now, onlyTrades.length ? leadsConfig.maxQueriesPerRun * 4 : budget);
const planned = all
  .filter((p) => !onlyTrades.length || onlyTrades.includes(p.categoryId))
  .filter((p) => !onlyCities.length || onlyCities.includes(p.city.toLowerCase()))
  .slice(0, onlyTrades.length ? limitOverride ?? all.length : all.length);

if (dryRun) {
  const countries = [...new Set(planned.map((p) => p.country))];
  const target = Number((leadsConfig as unknown as { minLeadsPerRun?: number }).minLeadsPerRun ?? 0);
  console.log(`Dry run: ${planned.length} searches across ${countries.join(', ')} only. Daily target: ${target} new US leads. Providers, in order: ${rulesConfig.search.order.join(', ')}. No key needed. No network call, no file write.${maxQueries ? ` Capped at ${maxQueries} queries for one run.` : ''}\n`);
  for (const p of planned) console.log(`  [${p.category}] ${p.query}`);
  console.log(`\nStorage: ${storageName()}. Output: ${leadsConfig.output}.`);
  console.log(`Quality rules: config/rules.json (list articles, directories, chains, franchises, lead-gen pages are rejected).`);
  process.exit(0);
}

function sentences(text: string): string[] {
  return String(text ?? '')
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function factSentence(content: string, name: string): string | null {
  const words = name
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2);
  if (!words.length) return null;
  return sentences(content).find((s) => {
    const low = s.toLowerCase();
    return words.every((w) => low.includes(w));
  }) ?? null;
}

const PHONE_PATTERNS = [
  /(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/,
  /\+44\s?\d{2,4}\s?\d{3,4}\s?\d{3,4}/,
  /0\d{2,4}\s?\d{3,4}\s?\d{3,4}/,
  /(?:\+?61[\s.-]?)?0?4\d{2}[\s.-]?\d{3}[\s.-]?\d{3}/,
  /(?:\+?61[\s.-]?)?\(?0\d\)?[\s.-]?\d{4}[\s.-]?\d{4}/,
  /(?:\+?64[\s.-]?)?0?\d{1,2}[\s.-]?\d{3,4}[\s.-]?\d{3,4}/,
  /\+\d{7,15}/,
];

function phoneFor(sentence: string | null): string | undefined {
  if (!sentence) return undefined;
  for (const re of PHONE_PATTERNS) {
    const m = sentence.match(re);
    if (m) {
      const digits = normalizePhone(m[0]);
      if (digits.length >= quality.minPhoneDigits && digits.length <= 15) return m[0].trim();
    }
  }
  return undefined;
}

function ratingFor(sentence: string | null): number | undefined {
  if (!sentence) return undefined;
  const m = sentence.match(/([0-5](?:\.\d)?)\s*(?:\/\s*5|out of 5|stars?|★)/i);
  if (!m) return undefined;
  const n = Number(m[1]);
  return n > 0 && n <= 5 ? n : undefined;
}

function reviewsFor(sentence: string | null): number | undefined {
  if (!sentence) return undefined;
  const m = sentence.match(/([\d,]{1,7})\s*(?:google\s+)?(?:reviews?|ratings?)/i);
  if (!m) return undefined;
  const n = Number(m[1].replace(/,/g, ''));
  return Number.isFinite(n) ? n : undefined;
}

function unansweredFor(sentence: string | null): number | undefined {
  if (!sentence) return undefined;
  const m = sentence.match(/(\d{1,4})\s*(?:of\s+\d+\s+)?(?:google\s+)?reviews?\s+(?:with\s+)?(?:no\s+(?:owner\s+)?reply|unanswered|unreplied)/i);
  return m ? Number(m[1]) : undefined;
}

function photosFor(sentence: string | null): number | undefined {
  if (!sentence) return undefined;
  const m = sentence.match(/(\d{1,4})\s+photos?/i);
  return m ? Number(m[1]) : undefined;
}

function hoursFor(sentence: string | null): boolean {
  if (!sentence) return false;
  return /(mon|tue|wed|thu|fri|sat|sun)[a-z]*[^.]{0,28}\d{1,2}(?::\d{2})?\s*(?:am|pm)/i.test(sentence) ||
    /\b(open|closed)\b.{0,20}\d{1,2}(?::\d{2})?\s*(?:am|pm)/i.test(sentence);
}

function openedFor(content: string): string | undefined {
  const text = String(content ?? '');
  const since = text.match(/\b(?:since|opened in|opened|established in|established|serving since|founded in|founded)\s*(?:in\s*)?((?:19|20)\d{2})\b/i);
  return since ? since[1] : undefined;
}

function websiteFor(url: string, content: string, ownDomain: boolean): Lead['website'] {
  const explicitNone = /\b(no website|without a website|has no site|facebook page instead of (?:a )?(?:website|site)|only (?:uses? )?(?:a )?facebook)\b/i.test(content);
  if (explicitNone) return { status: 'none' };
  if (ownDomain) return { status: 'unknown', url };
  return { status: 'unknown' };
}

function socialFor(url: string, content: string): Lead['social'] {
  const text = `${url} ${content}`.toLowerCase();
  const platforms: string[] = [];
  if (text.includes('facebook.com')) platforms.push('Facebook');
  if (text.includes('instagram.com')) platforms.push('Instagram');
  if (!platforms.length) return { platforms: [], lastPostDays: null, known: false };
  return { platforms, lastPostDays: null, known: true };
}

function slug(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48);
}

function mergeFacts(existing: Lead, incoming: Lead): Lead {
  const merged: Lead = { ...existing };
  for (const key of ['business', 'category', 'neighborhood', 'country', 'countryCode', 'currency', 'phone', 'email', 'address', 'openedAt'] as const) {
    if (incoming[key]) merged[key] = incoming[key] as never;
  }
  if (incoming.hoursListed) merged.hoursListed = true;
  if (incoming.website.status !== 'unknown' || !merged.website.url) merged.website = { ...merged.website, ...incoming.website };
  for (const [key, val] of Object.entries(incoming.google)) {
    if (typeof val === 'number') merged.google = { ...merged.google, [key]: val };
  }
  if (incoming.social.known && !merged.social.known) merged.social = incoming.social;
  const sources = [...(merged.sources ?? [])];
  let added = false;
  for (const source of incoming.sources) {
    if (!sources.some((s) => s.url === source.url)) {
      sources.push(source);
      added = true;
    }
  }
  merged.sources = sources;
  if (added) merged.fetchedAt = incoming.fetchedAt;
  return merged;
}

const { leads: existingLeads, storage } = await loadLeads();
const leads: Lead[] = [...existingLeads];
const signals = await loadSignals();
const knownNames = new Set(leads.map((l) => `${normalizeName(l.business)}|${l.neighborhood.toLowerCase()}`));

// Article titles are signals, not leads. Keep the business name and the article
// URL so the next finder run can search for that business by name.
function rememberSignal(title: string, url: string, plan: SearchPlan) {
  const business = newsBusinessName(title);
  if (!business || business.length < 3 || business.length > 60) return;
  if (isGenericTitle(business)) return;
  const key = `${normalizeName(business)}|${plan.city.toLowerCase()}`;
  if (knownNames.has(key)) return;
  if (signals.some((s) => `${normalizeName(s.business)}|${s.city.toLowerCase()}` === key)) return;
  signals.push({
    id: `sig-${slug(business)}-${slug(plan.city)}`,
    business,
    city: plan.city,
    country: plan.country,
    countryCode: plan.marketCode,
    category: plan.category,
    articleUrl: url,
    articleTitle: title,
    seenAt: nowIso,
    status: 'new',
  });
}

// Pending signals go first, one plain name search each. This is how a launch
// story turns into a lead only when the business itself shows up.
const signalPlans: { plan: SearchPlan; signal: Signal }[] = (searchOn ? signals : [])
  .filter((s) => s.status === 'new')
  .slice(0, 10)
  .map((signal) => ({
    signal,
    plan: {
      query: `"${signal.business}" ${signal.city} ${signal.country}`,
      category: signal.category,
      categoryId: 'signal',
      marketCode: signal.countryCode,
      country: signal.country,
      currency: 'USD',
      region: '',
      city: signal.city,
      state: undefined,
    },
  }));
const nowIso = now.toISOString();
const rejected = new Map<string, number>();
let facts = 0;
let newLeads = 0;
let errors = 0;
let allProvidersFailed = false;
const usedProviders = new Map<SearchProvider, { searches: number; results: number }>();

const runs = searchOn
  ? [...signalPlans, ...planned.map((plan) => ({ plan, signal: undefined as Signal | undefined }))]
  : [];

for (const { plan, signal } of runs) {
  try {
    // The desk sells in the United States only. A plan for another market is
    // never searched, so no non-US business can enter the file.
    if (!isUsMarket(plan.marketCode)) {
      rejected.set('not a US business', (rejected.get('not a US business') ?? 0) + 1);
      if (signal) signal.status = 'known';
      continue;
    }
    const { provider, results, attempts } = await searchQuery(plan.query, onlyProvider);
    if (!provider) {
      const detail = attempts
        .map((a) => `${a.provider}: ${a.skipped ? `skipped (${a.error})` : a.error ?? 'no results'}`)
        .join('; ');
      console.warn(`  no provider returned results · ${plan.query} — ${detail}`);
      if (attempts.length && attempts.every((a) => a.blocked)) {
        allProvidersFailed = true;
        console.error('\nEvery provider is blocking this machine. Stopping the run. The leads file was not changed.');
        break;
      }
      continue;
    }
    const tally = usedProviders.get(provider) ?? { searches: 0, results: 0 };
    usedProviders.set(provider, { searches: tally.searches + 1, results: tally.results + results.length });
    for (const result of results) {
      const title = String(result.title ?? '');
      const content = String(result.content ?? '');
      if (isNewsTitle(title)) {
        rejected.set('news or launch story (saved as a signal)', (rejected.get('news or launch story (saved as a signal)') ?? 0) + 1);
        rememberSignal(title, result.url, plan);
        continue;
      }
      // Bing ignores the city in the query, so every result must prove the city
      // itself: the title or the snippet must name the market town or a town on
      // the alias list. A URL alone does not count, and the rule is not loosened.
      const aliases = (sourcesJson.cityAliases as Record<string, string[]>)[plan.city] ?? [];
      const towns = [plan.city, ...aliases].map((t) => normalizeName(t)).filter((t) => t.length > 2);
      const hay = normalizeName(`${title} ${content}`);
      if (plan.city && !towns.some((town) => hay.includes(town))) {
        rejected.set('not in this city (title or snippet)', (rejected.get('not in this city (title or snippet)') ?? 0) + 1);
        continue;
      }
      const sentence = cleanName(title) ? factSentence(content, cleanName(title) as string) : null;
      const candidatePhone = phoneFor(sentence);
      const assessment = assessCandidate({ title, url: result.url, content }, candidatePhone);
      if (!assessment.ok || !assessment.name) {
        rejected.set(assessment.reason, (rejected.get(assessment.reason) ?? 0) + 1);
        continue;
      }
      // Defence in depth: the market guard above already keeps the run US only.
      if (!isUsMarket(plan.marketCode) || plan.country !== 'United States') {
        rejected.set('not a US business', (rejected.get('not a US business') ?? 0) + 1);
        continue;
      }
      const incoming: Lead = {
        id: `search-${slug(assessment.name)}-${slug(plan.city)}-${plan.marketCode.toLowerCase()}`,
        business: assessment.name,
        category: plan.category,
        neighborhood: plan.city,
        country: plan.country,
        countryCode: 'US',
        currency: 'USD',
        website: websiteFor(result.url, `${title} ${content}`, assessment.ownDomain),
        google: {},
        social: socialFor(result.url, content),
        branding: {},
        sources: [
          { url: result.url, title: title || undefined, seenAt: nowIso, provider },
          ...(signal ? [{ url: signal.articleUrl, title: signal.articleTitle, seenAt: signal.seenAt }] : []),
        ],
        fetchedAt: nowIso,
        source: 'search',
        status: 'new',
        followUps: 0,
        notes: [],
        builds: [],
      };
      const phone = candidatePhone;
      if (phone) incoming.phone = phone;
      const rating = ratingFor(sentence);
      const reviews = reviewsFor(sentence);
      const unanswered = unansweredFor(sentence);
      const photos = photosFor(sentence);
      if (rating !== undefined) incoming.google.rating = rating;
      if (reviews !== undefined) incoming.google.reviews = reviews;
      if (unanswered !== undefined) incoming.google.unansweredReviews = unanswered;
      if (photos !== undefined) incoming.google.photos = photos;
      if (hoursFor(sentence)) incoming.hoursListed = true;
      const opened = openedFor(`${title} ${content}`);
      if (opened) incoming.openedAt = opened;

      // The junk gate at ingest: a category page, a directory site or a hospital
      // never enters the store, so it can never reach the queue.
      const junk = junkReason(incoming);
      if (junk) {
        rejected.set(`junk gate: ${junk}`, (rejected.get(`junk gate: ${junk}`) ?? 0) + 1);
        continue;
      }
      facts++;

      const dupIndex = leads.findIndex((l) => duplicateReason(l, incoming) !== null);
      if (dupIndex >= 0) {
        leads[dupIndex] = mergeFacts(leads[dupIndex], incoming);
      } else {
        leads.push(incoming);
        newLeads++;
      }
    }
    if (signal) signal.status = 'searched';
    console.log(`  ${results.length} results from ${provider} · ${plan.city} · ${plan.query}${signal ? ' (signal)' : ''}`);
  } catch (err) {
    errors++;
    console.warn(`  search failed (${plan.query}): ${err instanceof Error ? err.message : err}`);
  }
}

// Nominatim is the main source, and the one that answers this machine. One
// pass covers every Ohio city and every trade group. Paging is allowed on the
// host, so a city and a term can give more than one page. The other sources
// (search, directory, Overpass boxes) are switched off in config/sources.json.
const dailyTarget = Number((leadsConfig as unknown as { minLeadsPerRun?: number }).minLeadsPerRun ?? 0);
const byGroupTotals: Record<string, number> = {};
const nominatimFailures: string[] = [];
let nominatimAdded = 0;
let nominatimAsked = 0;
let nominatimCached = 0;
let nominatimPages = 0;
let nominatimBlocked = '';
let shortLine = '';

if (sourcesConfig.nominatim.enabled && !nominatimBlocked) {
  const groups = sourcesConfig.trades ?? [];
  const citiesOhio = (sourcesConfig.nominatim.cities ?? [])
    .filter((c) => !onlyCities.length || onlyCities.includes(c.toLowerCase()))
    .slice(0, maxQueries || undefined);
  const day = Math.floor(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) / 86_400_000);
  console.log(`\nNominatim pass: ${citiesOhio.length} Ohio cities, ${groups.length} trade groups, up to ${sourcesConfig.nominatim.pages} pages each.`);
  for (const [index, city] of citiesOhio.entries()) {
    if (nominatimBlocked) break;
    const run = await topUpFromNominatim(leads, city, 'OH', groups, sourcesConfig.nominatim, nowIso, index, day);
    leads.splice(0, leads.length, ...run.leads);
    nominatimAdded += run.added;
    newLeads += run.added;
    facts += run.added;
    nominatimAsked += run.asked;
    nominatimCached += run.cached;
    nominatimPages += run.pages;
    for (const [id, count] of Object.entries(run.byGroup)) byGroupTotals[id] = (byGroupTotals[id] ?? 0) + count;
    if (run.failed.length) nominatimFailures.push(...run.failed);
    // Resumable: save after each city, so a kill only loses the city in flight.
    await saveLeads(leads, new Date().toISOString());
    console.log(`  ${city}: +${run.added} (${run.asked} asked, ${run.cached} cached, ${run.pages} pages) · saved`);
    if (run.failed.some((line) => /blocked this machine/.test(line))) {
      nominatimBlocked = run.failed.find((line) => /blocked this machine/.test(line)) ?? 'nominatim blocked';
    }
  }
}

if (nominatimBlocked) console.warn(`Nominatim stopped the pass: ${nominatimBlocked}`);
if (!searchOn) console.log('Search layer is off (DuckDuckGo blocks this machine); Nominatim carried the run.');

// One clear line when the day is short, with the reason, and the leads found
// are kept. A lead is never invented to fill the gap.
if (dailyTarget > 0 && newLeads < dailyTarget) {
  const reasons: string[] = [];
  const notInCity = [...rejected.entries()]
    .filter(([reason]) => reason.startsWith('not in this city'))
    .reduce((sum, [, count]) => sum + count, 0);
  if (notInCity) reasons.push(`${notInCity} search results did not name the city`);
  if (nominatimFailures.length) reasons.push(`nominatim failed (${nominatimFailures[0]})`);
  if (nominatimBlocked) reasons.push(`nominatim blocked (${nominatimBlocked})`);
  if (!reasons.length) reasons.push('no source returned a new business');
  shortLine = `Short of the daily target: ${newLeads} of ${dailyTarget} new leads. Reason: ${reasons.join('; ')}.`;
}

if (facts === 0) {
  const rejectedTotal = [...rejected.values()].reduce((a, b) => a + b, 0);
  if (rejectedTotal) {
    console.error('\nWhy nothing was kept:');
    for (const [reason, count] of [...rejected.entries()].sort((a, b) => b[1] - a[1])) {
      console.error(`  ${String(count).padStart(3)}  ${reason}`);
    }
  }
  console.error('\nNo business facts were kept, so the leads file was not changed.');
  if (usedProviders.size) console.error(`Providers that answered: ${[...usedProviders.keys()].join(', ')}.`);
  process.exit(1);
}

leads.sort((a, b) => String(a.business).localeCompare(String(b.business)));
await saveLeads(leads, nowIso);

for (const signal of signals) {
  if (leads.some((l) => normalizeName(l.business) === normalizeName(signal.business) && l.neighborhood.toLowerCase() === signal.city.toLowerCase())) {
    signal.status = 'known';
  }
}
await saveSignals(signals);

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
  if (newLeads < target) console.log(`Below the daily target. ${shortLine}`);
  const foreign = countries.filter((c) => c !== 'US');
  if (foreign.length) console.log(`Leads outside the US in the file (kept from an older run): ${foreign.join(', ')}.`);
}
console.log(`Found by: Nominatim ${nominatimAdded} leads (${nominatimAsked} asked, ${nominatimCached} cached, ${nominatimPages} pages)${usedProviders.size ? ` · ${[...usedProviders.keys()].join(', ')}` : ''}.`);
if (Object.keys(byGroupTotals).length) {
  console.log(`Nominatim new leads by trade group: ${sourcesConfig.trades.map((g) => `${g.id} ${byGroupTotals[g.id] ?? 0}`).join(' · ')}.`);
}
if (shortLine) console.log(shortLine);
const blockedNow = blockedProviders();
if (blockedNow.length) console.log(`Blocked this run (no further requests): ${blockedNow.join(', ')}.`);
console.log(`Rejected ${[...rejected.values()].reduce((a, b) => a + b, 0)} results as not a single business:`);
for (const [reason, count] of [...rejected.entries()].sort((a, b) => b[1] - a[1])) console.log(`  ${String(count).padStart(3)}  ${reason}`);
const pending = signals.filter((s) => s.status === 'new').length;
console.log(`Article signals: ${signalPlans.length} searched this run · ${pending} waiting for a name search.`);
console.log(`Markets this run: ${[...new Set(planned.map((p) => p.country))].join(', ')}. Rotating markets: ${names}.`);
console.log(`Saved to ${storage === 'supabase' ? 'Supabase leads table' : leadsConfig.output} at ${nowIso}.`);
console.log('Next: npm run enrich, then npm run send:batch. Re-running is safe.');
