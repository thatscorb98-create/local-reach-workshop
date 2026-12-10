// One directory source that lists businesses for a city page, read as plain
// HTML. Providers are tried in order and the first one that answers without a
// block is used: bbb.org city pages, chamberofcommerce.com city pages, then
// yellowpages.com search pages. A provider that blocks the machine (403, 429 or
// a challenge page) is dropped for the rest of the run.
//
// The city check is the same one the rest of the finder uses: a record must name
// the market town, or a town on the alias list, in its own address or name.
// A record without a phone or a website is not kept, and its website stays
// unknown when the page does not give one.
import path from 'node:path';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { osmLead } from './osm';
import { duplicateReason, normalizeName, normalizePhone } from './leadQuality';
import { root } from './env.mjs';
import type { Lead } from '../../src/lib/types';

const USER_AGENT = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36';
const CACHE_DIR = path.join(root, 'data', 'directory-cache');

export interface DirectoryProvider {
  id: string;
  url: string;
}

export interface DirectoryConfig {
  minGapMs: number;
  pages: number;
  providers: DirectoryProvider[];
}

export interface DirectoryBusiness {
  name: string;
  phone?: string;
  website?: string;
  address?: string;
  town?: string;
  pageUrl?: string;
}

async function readJson<T>(file: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(file, 'utf8')) as T;
  } catch {
    return null;
  }
}

async function writeJson(file: string, value: unknown) {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

function stripTags(html: string): string {
  return html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
}

// Pure parser: one directory page to business records. It reads the JSON-LD
// LocalBusiness blocks first, then the microdata cards. Exported for the test.
export function directoryBusinesses(html: string, pageUrl: string): DirectoryBusiness[] {
  const out: DirectoryBusiness[] = [];
  const seen = new Set<string>();
  const push = (item: DirectoryBusiness) => {
    const name = String(item.name ?? '').trim();
    if (!name || name.length > 80) return;
    if (!item.phone && !item.website) return;
    if (item.phone && normalizePhone(item.phone).length < 10) delete item.phone;
    const key = normalizeName(name);
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ ...item, name, pageUrl });
  };

  for (const block of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    let json: unknown;
    try {
      json = JSON.parse(block[1]);
    } catch {
      continue;
    }
    const items = Array.isArray(json) ? json : [json];
    for (const item of items as Record<string, unknown>[]) {
      const types = [item['@type']].flat().map((t) => String(t).toLowerCase());
      if (!types.some((t) => t.includes('business') || t === 'organization' || t === 'store')) continue;
      const address = (item.address ?? {}) as Record<string, string>;
      push({
        name: String(item.name ?? ''),
        phone: item.telephone ? String(item.telephone) : undefined,
        website: item.url ? String(item.url) : undefined,
        town: address.addressLocality ? String(address.addressLocality) : undefined,
        address: [address.streetAddress, address.addressLocality].filter(Boolean).join(', ') || undefined,
      });
    }
  }

  // Microdata cards: a heading, then a telephone link and an external site link.
  for (const card of html.matchAll(/<(?:div|li|article)[^>]+class="[^"]*(?:result|card|listing)[^"]*"[\s\S]{0,4000}?<\/(?:div|li|article)>/gi)) {
    const chunk = card[0];
    const heading = chunk.match(/<(?:h2|h3|h4)[^>]*>([\s\S]*?)<\/(?:h2|h3|h4)>/i);
    if (!heading) continue;
    const phone = chunk.match(/href="tel:([^"]+)"/i)?.[1];
    const site = chunk.match(/href="(https?:\/\/(?!www\.(?:bbb|chamberofcommerce|yellowpages)\.)[^"]+)"/i)?.[1];
    push({
      name: stripTags(heading[1]),
      phone: phone ? decodeURIComponent(phone) : undefined,
      website: site,
      address: stripTags(chunk).slice(0, 120),
    });
  }
  return out;
}

function blockedPage(status: number, html: string): boolean {
  if (status === 403 || status === 429) return true;
  return /captcha|are you a robot|access denied|unusual traffic/i.test(html.slice(0, 4000));
}

function townOk(business: DirectoryBusiness, city: string, aliases: string[]): boolean {
  const hay = normalizeName(`${business.town ?? ''} ${business.address ?? ''} ${business.name}`);
  const towns = [city, ...aliases].map((t) => normalizeName(t)).filter((t) => t.length > 2);
  return towns.some((town) => hay.includes(town));
}

function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_match, key: string) => values[key] ?? '');
}

export interface DirectoryRun {
  leads: Lead[];
  added: number;
  provider: string;
  pages: number;
  blocked: string[];
  failed: string[];
}

// One town, one provider, page by page.
export async function topUpFromDirectory(
  leads: Lead[],
  city: string,
  state: string,
  term: string,
  config: DirectoryConfig,
  aliases: string[],
  targetNewLeads: number,
  existingNew: number,
  seenAt: string,
): Promise<DirectoryRun> {
  const merged = [...leads];
  const blocked: string[] = [];
  const failed: string[] = [];
  let added = 0;
  let provider = '';
  let pagesRead = 0;
  const citySlug = normalizeName(city).replace(/\s+/g, '-');
  const termSlug = normalizeName(term).replace(/\s+/g, '-');

  for (const candidate of config.providers) {
    if (added + existingNew >= targetNewLeads) break;
    let answered = false;
    for (let page = 1; page <= Math.max(1, config.pages); page += 1) {
      if (added + existingNew >= targetNewLeads) break;
      const url = fill(candidate.url, { citySlug, termSlug, city: encodeURIComponent(city), page: String(page) });
      const cacheFile = path.join(CACHE_DIR, `${candidate.id}-${citySlug}-${termSlug}-${page}.html`);
      let html = await readFile(cacheFile, 'utf8').catch(() => null);
      if (html === null) {
        try {
          const res = await fetch(url, { headers: { 'user-agent': USER_AGENT, accept: 'text/html' }, signal: AbortSignal.timeout(25_000) });
          const body = await res.text();
          if (blockedPage(res.status, body)) {
            blocked.push(`${candidate.id} ${res.status}`);
            break;
          }
          if (!res.ok) {
            failed.push(`${candidate.id} ${res.status}`);
            continue;
          }
          html = body;
          await mkdir(CACHE_DIR, { recursive: true });
          await writeFile(cacheFile, body, 'utf8');
          await new Promise((resolve) => setTimeout(resolve, config.minGapMs));
        } catch (err) {
          failed.push(`${candidate.id}: ${err instanceof Error ? err.message : String(err)}`);
          continue;
        }
      }
      answered = true;
      provider = candidate.id;
      pagesRead += 1;
      for (const business of directoryBusinesses(html, url)) {
        if (!townOk(business, city, aliases)) continue;
        const incoming = osmLead(
          { name: business.name, category: term, website: business.website, phone: business.phone, address: business.address, osmUrl: url },
          city,
          state,
          seenAt,
          `Directory · ${candidate.id}`,
        );
        incoming.source = 'directory';
        incoming.sources = [{ url, title: `${candidate.id} directory page`, seenAt }];
        if (merged.some((lead) => duplicateReason(lead, incoming) !== null)) continue;
        merged.push(incoming);
        added += 1;
      }
    }
    if (answered) break;
  }
  return { leads: merged, added, provider, pages: pagesRead, blocked, failed };
}
