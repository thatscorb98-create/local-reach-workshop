#!/usr/bin/env node
// Real lead finder: Tavily web search -> facts only -> public/data/leads.json
// (or the Supabase leads table when SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY
// are set). Safe to re-run: leads merge by name + area and outreach state is
// never touched. Run: npm run find:leads
import { loadEnv, readJson, requireValue } from './lib/env.mjs';
import { loadLeads, saveLeads, storageName } from './lib/leadsStore.mjs';

await loadEnv();

const flags = new Set(process.argv.slice(2));
const dryRun = flags.has('--dry-run');
const limitArg = process.argv.indexOf('--limit');
const limitOverride = limitArg >= 0 ? Number(process.argv[limitArg + 1]) : null;

const leadCfg = await readJson('config/leads.json', null);
if (!leadCfg || !Array.isArray(leadCfg.categories)) {
  console.error('config/leads.json is missing or has no categories.');
  process.exit(1);
}

const queries = leadCfg.categories.flatMap((c) =>
  c.queries.map((q) => ({ query: q, category: c.label })),
);
const maxQueries = Number(limitOverride ?? leadCfg.maxQueriesPerRun ?? 30);
const start = Math.floor(Date.now() / 86_400_000) % Math.max(queries.length, 1);
const planned = Array.from({ length: Math.min(maxQueries, queries.length) }, (_, i) => queries[(start + i) % queries.length]);

if (dryRun) {
  console.log(`Dry run: ${planned.length} Tavily searches (${leadCfg.area}), no network calls, no file write.\n`);
  for (const p of planned) console.log(`  [${p.category}] ${p.query}`);
  console.log(`\nStorage: ${storageName()}. Output: ${leadCfg.output ?? 'public/data/leads.json'}.`);
  process.exit(0);
}

const apiKey = requireValue('TAVILY_API_KEY', 'make one at https://tavily.com and add it to .env');
const DIRECTORY = (leadCfg.directoryHosts ?? []).map((h) => h.toLowerCase());
const NEIGHBORHOODS = (leadCfg.neighborhoods ?? []).map((n) => n.toLowerCase());
const isDirectory = (host) => DIRECTORY.some((d) => host === d || host.endsWith(`.${d}`));

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    return '';
  }
}

function sentences(text) {
  return String(text ?? '')
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function factSentence(content, name) {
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

const BAD_NAME = /^(the\s+)?(\d+\s+)?(best|top|new|great|cheap|cheapest|popular|local|where|how|why|what|guide|list|review|reviews|things|find|search|discover|explore|cleveland)\b/i;

function nameFromTitle(title) {
  const first = String(title ?? '')
    .split(/\s+[|–—]\s+|\s+-\s+/)[0]
    .replace(/["“”]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/[.,;:]+$/, '')
    .trim();
  if (!first || first.length < 2 || first.length > 70) return null;
  if (first.split(/\s+/).length > 9) return null;
  if (BAD_NAME.test(first)) return null;
  if (/[?]|\bnear me\b|\bbest \d+\b|\btop \d+\b|\d+ best\b/i.test(first)) return null;
  return first;
}

function areaFor(text) {
  const low = String(text ?? '').toLowerCase();
  const hit = NEIGHBORHOODS.find((n) => low.includes(n));
  if (!hit) return 'Cleveland';
  return hit.split(' ').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}

function phoneFor(sentence) {
  if (!sentence) return undefined;
  const m = sentence.match(/\(?(216|440|330|234)\)?[\s.\-]?(\d{3})[\s.\-]?(\d{4})/);
  if (!m) return undefined;
  return `(${m[1]}) ${m[2]}-${m[3]}`;
}

function emailFor(sentence) {
  if (!sentence) return undefined;
  const m = sentence.match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i);
  return m ? m[0].toLowerCase() : undefined;
}

function ratingFor(sentence) {
  if (!sentence) return undefined;
  const m = sentence.match(/([0-5](?:\.\d)?)\s*(?:\/\s*5|out of 5|stars?|★)/i);
  if (!m) return undefined;
  const n = Number(m[1]);
  return n > 0 && n <= 5 ? n : undefined;
}

function reviewsFor(sentence) {
  if (!sentence) return undefined;
  const m = sentence.match(/([\d,]{1,7})\s*(?:google\s+)?(?:reviews?|ratings?)/i);
  if (!m) return undefined;
  const n = Number(m[1].replace(/,/g, ''));
  return Number.isFinite(n) ? n : undefined;
}

function unansweredFor(sentence) {
  if (!sentence) return undefined;
  const m = sentence.match(/(\d{1,4})\s*(?:of\s+\d+\s+)?(?:google\s+)?reviews?\s+(?:with\s+)?(?:no\s+(?:owner\s+)?reply|unanswered|unreplied)/i);
  return m ? Number(m[1]) : undefined;
}

function photosFor(sentence) {
  if (!sentence) return undefined;
  const m = sentence.match(/(\d{1,4})\s+photos?/i);
  return m ? Number(m[1]) : undefined;
}

function hoursFor(sentence) {
  if (!sentence) return false;
  return /(mon|tue|wed|thu|fri)[a-z]*[^.]{0,24}\d{1,2}(?::\d{2})?\s*(?:am|pm)/i.test(sentence);
}

function websiteFor(result, content) {
  const host = hostOf(result.url);
  const explicitNone = /\b(no website|without a website|has no site|facebook page instead of (?:a )?(?:website|site)|only (?:uses? )?(?:a )?facebook)\b/i.test(content);
  if (explicitNone) return { status: 'none' };
  if (host && !isDirectory(host)) return { status: 'unknown', url: result.url };
  return { status: 'unknown' };
}

function socialFor(result, sentence) {
  const text = `${result.title ?? ''} ${sentence ?? ''}`.toLowerCase();
  const platforms = [];
  if (text.includes('facebook')) platforms.push('Facebook');
  if (text.includes('instagram')) platforms.push('Instagram');
  if (!platforms.length) return { platforms: [], lastPostDays: null, known: false };
  return { platforms, lastPostDays: null, known: true };
}

async function search(query) {
  const res = await fetch('https://api.tavily.com/search', {
    method: 'POST',
    headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      query,
      search_depth: 'basic',
      max_results: Math.min(Number(leadCfg.maxResultsPerQuery ?? 10), 20),
      include_answer: false,
    }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Tavily ${res.status}: ${body.slice(0, 160)}`);
  }
  const data = await res.json();
  return Array.isArray(data.results) ? data.results : [];
}

function slug(text) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 56);
}

function existingKey(lead) {
  return `${String(lead.business).trim().toLowerCase()}|${String(lead.neighborhood ?? '').trim().toLowerCase()}`;
}

function mergeFacts(existing, incoming) {
  const merged = { ...existing };
  for (const key of ['business', 'category', 'neighborhood', 'phone', 'email', 'address']) {
    if (incoming[key]) merged[key] = incoming[key];
  }
  if (typeof incoming.hoursListed === 'boolean' && incoming.hoursListed) merged.hoursListed = true;
  if (incoming.website?.status && incoming.website.status !== 'unknown') merged.website = incoming.website;
  else if (incoming.website?.url && !merged.website?.url) merged.website = { status: merged.website?.status ?? 'unknown', url: incoming.website.url };
  for (const [key, val] of Object.entries(incoming.google ?? {})) {
    if (typeof val === 'number') merged.google = { ...(merged.google ?? {}), [key]: val };
  }
  if (incoming.social?.known && !merged.social?.known) merged.social = incoming.social;
  const sources = [...(merged.sources ?? [])];
  let added = false;
  for (const source of incoming.sources ?? []) {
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
const byKey = new Map(existingLeads.map((l) => [existingKey(l), l]));
const now = new Date().toISOString();
let found = 0;
let errors = 0;

for (const plan of planned) {
  try {
    const results = await search(plan.query);
    for (const result of results) {
      const title = String(result.title ?? '');
      const content = String(result.content ?? '');
      const name = nameFromTitle(title);
      if (!name) continue;
      const sentence = factSentence(content, name);
      const area = areaFor(`${title} ${sentence ?? content.slice(0, 300)}`);
      const incoming = {
        id: `search-${slug(name)}-${slug(area)}`,
        business: name,
        category: plan.category,
        neighborhood: area,
        website: websiteFor(result, `${title} ${content}`),
        google: {},
        social: socialFor(result, sentence),
        branding: {},
        sources: [{ url: result.url, title: title || undefined, seenAt: now }],
        fetchedAt: now,
        source: 'search',
        status: 'new',
        followUps: 0,
        notes: [],
        builds: [],
      };
      const phone = phoneFor(sentence);
      const email = emailFor(sentence);
      if (phone) incoming.phone = phone;
      if (email) incoming.email = email;
      const rating = ratingFor(sentence);
      const reviews = reviewsFor(sentence);
      const unanswered = unansweredFor(sentence);
      const photos = photosFor(sentence);
      const hours = hoursFor(sentence);
      if (rating !== undefined) incoming.google.rating = rating;
      if (reviews !== undefined) incoming.google.reviews = reviews;
      if (unanswered !== undefined) incoming.google.unansweredReviews = unanswered;
      if (photos !== undefined) incoming.google.photos = photos;
      if (hours) incoming.hoursListed = true;

      const key = existingKey(incoming);
      const previous = byKey.get(key);
      byKey.set(key, previous ? mergeFacts(previous, incoming) : incoming);
      found++;
    }
    console.log(`  ${results.length} results · ${plan.query}`);
  } catch (err) {
    errors++;
    console.warn(`  search failed (${plan.query}): ${err instanceof Error ? err.message : err}`);
  }
  await new Promise((r) => setTimeout(r, 250));
}

if (found === 0 && errors === planned.length) {
  console.error('\nEvery search failed. The leads file was not changed.');
  process.exit(1);
}

const leads = [...byKey.values()].sort((a, b) => String(a.business).localeCompare(String(b.business)));
await saveLeads(leads, now);

const newOnes = leads.filter((l) => !existingLeads.some((e) => e.id === l.id)).length;
console.log(`\n${found} result facts read · ${newOnes} new leads · ${leads.length} total`);
console.log(`Saved to ${storage === 'supabase' ? 'Supabase leads table' : leadCfg.output ?? 'public/data/leads.json'} at ${now}`);
console.log('Re-running is safe: leads merge by name + area and outreach state is kept.');
