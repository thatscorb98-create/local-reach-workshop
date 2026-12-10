#!/usr/bin/env node
// Free contact enrichment: fetch each lead's own website (one page plus
// /contact and /about when present), read robots.txt first, and pull only facts
// that are on the page: email, phone, address, hours, mobile viewport, HTTPS,
// contact form and copyright year.
//
//   npm run enrich
//   npm run enrich -- --dry-run
//   npm run enrich -- --limit 20
//
// A domain is fetched at most once a day; data/enrich-cache.json makes a re-run
// free. Nothing is invented: if a field is missing it stays empty and the lead
// is marked "no email found".
import path from 'node:path';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { loadEnv, root } from './lib/env.mjs';
import { loadLeads, saveLeads, storageName } from './lib/leadsStore.mjs';
import { assertConfig, rulesConfig } from '../src/lib/rules';
import { fetchText, extractFacts, originOf, robotsAllows, type Extracted, type PageResult } from './lib/enrich';
import { hostOf } from './lib/leadQuality';
import type { Lead, PageFetch } from '../src/lib/types';

await loadEnv();
assertConfig();

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const force = args.includes('--force');
const limitIdx = args.indexOf('--limit');
const limit = limitIdx >= 0 ? Number(args[limitIdx + 1]) : 0;
const cacheFile = path.join(root, 'data', 'enrich-cache.json');
const cfg = rulesConfig.enrichment;

interface CachedPage {
  url: string;
  status: number | null;
  ok: boolean;
  fetchedAt: string;
  extracted: Extracted;
}

interface CacheEntry {
  at: string;
  robots: string;
  robotsAt: string;
  pages: Record<string, CachedPage>;
}

type Cache = Record<string, CacheEntry>;

async function loadCache(): Promise<Cache> {
  try {
    return JSON.parse(await readFile(cacheFile, 'utf8')) as Cache;
  } catch {
    return {};
  }
}

async function saveCache(cache: Cache) {
  await mkdir(path.dirname(cacheFile), { recursive: true });
  await writeFile(cacheFile, `${JSON.stringify(cache, null, 2)}\n`, 'utf8');
}

const fresh = (iso: string | undefined): boolean => {
  if (!iso) return false;
  return Date.now() - new Date(iso).getTime() < cfg.cacheHours * 3600_000;
};

function listingSource(lead: Lead): string | undefined {
  return (lead.sources ?? []).map((s) => s.url).find((url) => /facebook\.com|instagram\.com/i.test(url));
}

function mergePages(lead: Lead, pages: PageFetch[]): PageFetch[] {
  const all = [...(lead.pages ?? [])];
  for (const page of pages) {
    const idx = all.findIndex((p) => p.url === page.url);
    if (idx >= 0) all[idx] = page;
    else all.push(page);
  }
  return all;
}

function applyFacts(lead: Lead, pages: PageFetch[], extracted: Extracted[], sourceUrl: string) {
  const emails = [...new Set(extracted.flatMap((x) => x.emails))];
  const phones = [...new Set(extracted.flatMap((x) => x.phones))];
  const hours = extracted.find((x) => x.hours)?.hours;
  const address = extracted.find((x) => x.address)?.address;
  const root = extracted[0];
  const oldCopyright = extracted.some((x) => x.oldCopyright);
  const copyrightYear = extracted.map((x) => x.copyrightYear).filter((y): y is number => typeof y === 'number').sort((a, b) => b - a)[0];

  const next: Lead = { ...lead };
  if (!next.email && emails.length) next.email = emails[0];
  if (!next.phone && phones.length) next.phone = phones[0];
  if (!next.address && address) next.address = address;
  if (hours) next.hoursListed = true;

  const wasNone = lead.website.status === 'none';
  let status = lead.website.status;
  if (!wasNone) {
    if (pages.length && !pages.some((p) => p.ok)) status = 'broken';
    else if (root?.mobileViewport === false) status = 'not_mobile';
    else if (oldCopyright) status = 'outdated';
    else if (pages.some((p) => p.ok)) status = 'ok';
  }

  next.website = { ...lead.website, status };
  next.pages = mergePages(lead, pages);
  next.enrichment = {
    fetchedAt: new Date().toISOString(),
    pages: next.pages,
    noEmailFound: !next.email,
    noPhoneFound: !next.phone,
    https: root?.https ?? (sourceUrl.startsWith('https://') ? true : null),
    mobileViewport: root?.mobileViewport ?? null,
    contactForm: root?.contactForm ?? null,
    ...(copyrightYear !== undefined ? { copyrightYear } : {}),
    oldCopyright: oldCopyright || null,
    ...(hours ? { hours } : {}),
    emailsFound: emails,
    phonesFound: phones,
  };
  return next;
}

const { leads, storage } = await loadLeads();
const cache = await loadCache();
const targets = leads
  .filter((l) => l.website.url && !/facebook\.com|instagram\.com/i.test(l.website.url))
  .slice(0, limit > 0 ? limit : undefined);

console.log(`Enrich: ${targets.length} leads with a website · storage ${storage} · cache ${cfg.cacheHours}h`);
if (dryRun) {
  for (const lead of targets.slice(0, 30)) console.log(`  ${lead.business} — ${lead.website.url}`);
  console.log(dryRun ? '\nDry run: no page was fetched, no file was written.' : '');
  process.exit(0);
}

let fetched = 0;
let cached = 0;
let emails = 0;
let phones = 0;
let noEmail = 0;
let failures = 0;

for (const [index, lead] of targets.entries()) {
  const site = lead.website.url as string;
  const origin = originOf(site);
  const host = hostOf(site);
  const entry = cache[host];
  const cacheHit = Boolean(entry && fresh(entry.at) && !force);

  if (cacheHit) {
    cached++;
    const pages: PageFetch[] = Object.values(entry.pages).map((p) => ({ url: p.url, status: p.status, ok: p.ok, fetchedAt: p.fetchedAt, kind: p.url === site ? 'site' : 'site' }));
    const extracted = Object.values(entry.pages).map((p) => p.extracted);
    const updated = applyFacts(lead, pages, extracted, site);
    Object.assign(lead, updated);
    if (updated.email) emails++;
    if (updated.phone) phones++;
    if (updated.enrichment?.noEmailFound) noEmail++;
    continue;
  }

  const robots = await fetchText(`${origin}/robots.txt`, cfg.timeoutMs);
  const robotsText = robots.ok ? robots.html : '';
  const entryNew: CacheEntry = { at: new Date().toISOString(), robots: robotsText, robotsAt: robotsText ? new Date().toISOString() : '', pages: {} };

  const pages: PageFetch[] = [];
  const extracted: Extracted[] = [];
  const paths = cfg.paths.slice(0, Math.max(1, cfg.maxPages));

  for (const pagePath of paths) {
    const url = pagePath === '/' ? site : `${origin}${pagePath}`;
    if (!robotsAllows(robotsText, pagePath)) {
      pages.push({ url, status: null, ok: false, fetchedAt: new Date().toISOString(), kind: pagePath === '/' ? 'site' : pagePath === '/contact' ? 'contact' : 'about', note: 'blocked by robots.txt' });
      continue;
    }
    const res: PageResult = await fetchText(url, cfg.timeoutMs);
    const kind = pagePath === '/' ? 'site' : pagePath === '/contact' ? 'contact' : 'about';
    pages.push({ url, status: res.status, ok: res.ok, fetchedAt: new Date().toISOString(), kind, ...(res.error ? { note: res.error } : {}) });
    if (res.ok && res.html) {
      const facts = extractFacts(res.html, res.finalUrl, new Date());
      extracted.push(facts);
      entryNew.pages[url] = { url, status: res.status, ok: true, fetchedAt: new Date().toISOString(), extracted: facts };
      fetched++;
    } else if (pagePath === '/') {
      // Keep the failure in the cache so a re-run does not knock twice today.
      entryNew.pages[url] = {
        url,
        status: res.status,
        ok: false,
        fetchedAt: new Date().toISOString(),
        extracted: { emails: [], phones: [], mobileViewport: true, https: url.startsWith('https://'), contactForm: false, oldCopyright: false },
      };
    }
    if (pagePath === '/' && !res.ok) break;
    await new Promise((r) => setTimeout(r, cfg.requestGapMs));
  }

  // A social listing page the business runs can still give a phone or hours.
  let listingExtracted: Extracted | null = null;
  if (extracted.every((x) => !x.phones.length)) {
    const listing = listingSource(lead);
    if (listing) {
      const res = await fetchText(listing, cfg.timeoutMs);
      pages.push({ url: listing, status: res.status, ok: res.ok, fetchedAt: new Date().toISOString(), kind: 'listing', ...(res.error ? { note: res.error } : {}) });
      if (res.ok) {
        listingExtracted = extractFacts(res.html, res.finalUrl, new Date());
        extracted.push(listingExtracted);
        entryNew.pages[listing] = { url: listing, status: res.status, ok: true, fetchedAt: new Date().toISOString(), extracted: listingExtracted };
        fetched++;
      }
    }
  }

  const updated = applyFacts(lead, pages, extracted, site);
  Object.assign(lead, updated);
  if (pages[0] && !pages[0].ok) failures++;
  if (updated.email) emails++;
  if (updated.phone) phones++;
  if (updated.enrichment?.noEmailFound) noEmail++;
  if (Object.keys(entryNew.pages).length) cache[host] = entryNew;

  if (index % 10 === 0) await saveCache(cache);
  console.log(`  ${index + 1}/${targets.length} ${lead.business}: ${updated.email ? `email ${updated.email}` : 'no email'}${updated.phone ? ` · phone ${updated.phone}` : ''} · ${updated.website.status}`);
  await new Promise((r) => setTimeout(r, 200));
}

await saveCache(cache);
await saveLeads(leads, new Date().toISOString());

console.log(`\nDomains fetched now: ${fetched} pages · cached domains: ${cached} · no page failures: ${failures}`);
console.log(`Emails on file for ${emails} leads this run · phones for ${phones} · no email found: ${noEmail}.`);
console.log(`Saved to ${storage === 'supabase' ? 'Supabase leads table' : 'the leads file'}. Cache: data/enrich-cache.json (re-runs are free for ${cfg.cacheHours}h).`);
