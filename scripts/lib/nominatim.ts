// Nominatim business search: the one public source that answers this machine.
// It needs no key, it answers for a city box by design, and its extratags carry
// phone, website and opening hours.
//
// One query for each city box and trade term. A page holds at most 50 rows, so
// a second page asks the same question again and leaves out the place ids that
// were already seen (exclude_place_ids). One request at a time, at least 1.2 s
// apart, with a contact address in the header, as the host asks.
//
// Every answer is cached on disk (data/nominatim-cache), so a repeat run never
// asks the same question again. A record without a phone or a website is not a
// lead: there is no way to reach it.
import path from 'node:path';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { businessFromTags, osmLead, type OsmBusiness } from './osm';
import { duplicateReason, normalizeName, normalizePhone } from './leadQuality';
import { ohioRecord } from '../../src/lib/place';
import { root } from './env.mjs';
import type { Lead } from '../../src/lib/types';

const ENDPOINT = 'https://nominatim.openstreetmap.org/search';
const CACHE_DIR = path.join(root, 'data', 'nominatim-cache');

export interface NominatimConfig {
  enabled: boolean;
  userAgent: string;
  contact: string;
  minGapMs: number;
  limit: number;
  pages: number;
  termsPerGroup: number;
  cities: string[];
}

export interface TradeGroup {
  id: string;
  label: string;
  terms: string[];
  /** The words that answer for a city box on this host. */
  nominatim?: string[];
}

export interface NominatimRow {
  place_id?: number;
  name?: string;
  class?: string;
  category?: string;
  type?: string;
  osm_type?: string;
  osm_id?: number;
  lat?: string;
  lon?: string;
  address?: Record<string, string>;
  extratags?: Record<string, string>;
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

// One request at a time for the whole run, whatever city or term asked.
let lastRequestAt = 0;
async function politeWait(minGapMs: number) {
  const wait = lastRequestAt ? minGapMs - (Date.now() - lastRequestAt) : 0;
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  lastRequestAt = Date.now();
}

// Pure parser: one Nominatim answer to business facts in this town. A street or
// a building is not a business, so the class and type must be a shop, an amenity
// we work in, a craft or an office. The trade term gives the category when the
// tag itself is a broad one (restaurant, hairdresser, car_repair). Exported for
// the rule test.
export function nominatimBusinesses(rows: NominatimRow[], city: string, term: string, label?: string): OsmBusiness[] {
  const out: OsmBusiness[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const name = String(row.name ?? '').trim();
    if (!name) continue;
    const kind = String(row.category ?? row.class ?? '');
    const type = String(row.type ?? '');
    if (!['shop', 'amenity', 'craft', 'office', 'healthcare', 'leisure'].includes(kind)) continue;
    if (!type) continue;
    const extra = row.extratags ?? {};
    const town =
      row.address?.city ?? row.address?.town ?? row.address?.village ?? row.address?.municipality ?? row.address?.suburb ?? '';
    const tags: Record<string, string> = {
      name,
      [kind]: type,
      phone: extra.phone ?? extra['contact:phone'] ?? '',
      website: extra.website ?? extra['contact:website'] ?? '',
      'addr:housenumber': row.address?.house_number ?? '',
      'addr:street': row.address?.road ?? '',
      'addr:city': town,
      'addr:state': row.address?.state ?? '',
    };
    const clean: Record<string, string> = {};
    for (const [key, value] of Object.entries(tags)) if (value) clean[key] = value;
    const business = businessFromTags(clean, { type: String(row.osm_type ?? 'node'), id: Number(row.osm_id) }, city, label ?? term);
    if (!business) continue;
    // The finder guard: the source address must be in Ohio, and the phone must
    // use an Ohio area code. A record from another state is dropped, never
    // filed under the Ohio town whose name it shares.
    const guard = ohioRecord({
      state: 'OH',
      city,
      phone: business.phone,
      addressState: clean['addr:state'],
      addressCity: clean['addr:city'] || city,
      hasSite: Boolean(business.website),
    });
    if (!guard.keep) continue;
    business.phone = guard.phone;
    if (!business.phone && !business.website) continue;
    if (business.phone && normalizePhone(business.phone).length < 10) continue;
    // Name and street are the same shop even when the name has a second word.
    const key = `${normalizeName(business.name)}|${normalizeName(business.address ?? '')}`;
    const byName = `${normalizeName(business.name)}|${normalizeName(city)}`;
    if (seen.has(key) || seen.has(byName)) continue;
    seen.add(key);
    seen.add(byName);
    out.push({ ...business, category: label ?? term });
  }
  return out;
}

export interface NominatimRun {
  leads: Lead[];
  added: number;
  asked: number;
  cached: number;
  pages: number;
  failed: string[];
  /** Per trade group, the count added in this city. */
  byGroup: Record<string, number>;
}

function cacheFile(city: string, term: string, page: number): string {
  const name = `${normalizeName(city).replace(/\s+/g, '-')}-${normalizeName(term).replace(/\s+/g, '-')}-p${page}.json`;
  return path.join(CACHE_DIR, name);
}

// One page of one question. Cached on disk by city, term and page.
async function askPage(
  city: string,
  term: string,
  page: number,
  cfg: NominatimConfig,
): Promise<{ rows: NominatimRow[]; asked: boolean; ids: number[] }> {
  const file = cacheFile(city, term, page);
  const saved = await readJson<{ rows: NominatimRow[]; asked: boolean; ids: number[] }>(file);
  if (saved) return saved;
  const asked = await (async () => {
    await politeWait(cfg.minGapMs);
    // A category search for one town. The host reads "<term> in <city>, Ohio"
    // as a business type in that town, which is the one query shape that
    // answers for shops and not only for places that carry the word in a name.
    const params = new URLSearchParams({
      format: 'jsonv2',
      addressdetails: '1',
      extratags: '1',
      limit: String(cfg.limit),
      q: `${term} in ${city}, Ohio`,
      countrycodes: 'us',
    });
    if (page > 1) {
      const earlier: number[] = [];
      for (let p = 1; p < page; p += 1) {
        const prior = await readJson<{ ids?: number[] }>(cacheFile(city, term, p));
        for (const id of prior?.ids ?? []) earlier.push(id);
      }
      if (earlier.length) params.set('exclude_place_ids', earlier.join(','));
    }
    const res = await fetch(`${ENDPOINT}?${params.toString()}`, {
      headers: {
        'user-agent': cfg.userAgent,
        accept: 'application/json',
        'accept-language': 'en-US,en;q=0.9',
      },
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`Nominatim ${res.status}`);
    return (await res.json()) as NominatimRow[];
  })();
  const ids = asked.map((r) => Number(r.place_id)).filter((id) => Number.isFinite(id));
  const value = { rows: asked, asked: true, ids };
  await writeJson(file, value);
  return value;
}

// Terms for one run: every group, a rotating pair from it, so all terms get used
// over several passes and a single pass still covers all eight groups.
function termsFor(group: TradeGroup, cityIndex: number, day: number, perGroup: number): string[] {
  const terms = group.nominatim?.length ? group.nominatim : group.terms;
  if (!terms.length) return [];
  const take = Math.max(1, Math.min(perGroup, terms.length));
  const start = (day + cityIndex * 3 + group.id.length) % terms.length;
  return Array.from({ length: take }, (_, i) => terms[(start + i) % terms.length]);
}

// Every trade group in one town box, page by page, until the source is done.
// A blocked answer stops the whole run at once: no more requests after a 403 or
// a 429.
export async function topUpFromNominatim(
  leads: Lead[],
  city: string,
  state: string,
  groups: TradeGroup[],
  cfg: NominatimConfig,
  seenAt: string,
  cityIndex = 0,
  day = 0,
): Promise<NominatimRun> {
  const merged = [...leads];
  const failed: string[] = [];
  const byGroup: Record<string, number> = {};
  let added = 0;
  let asked = 0;
  let cached = 0;
  let pages = 0;
  const addressKey = (lead: Lead) => `${normalizeName(lead.business)}|${normalizeName(lead.address ?? '')}`;
  const knownAddresses = new Set(merged.map(addressKey).filter((k) => !k.endsWith('|')));

  for (const group of groups) {
    for (const term of termsFor(group, cityIndex, day, cfg.termsPerGroup)) {
      for (let page = 1; page <= Math.max(1, cfg.pages); page += 1) {
        let answer: { rows: NominatimRow[]; asked: boolean; ids: number[] };
        try {
          answer = await askPage(city, term, page, cfg);
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          failed.push(`${city} · ${term} · page ${page}: ${message}`);
          if (/ (403|429)$/.test(message)) {
            failed.push('nominatim blocked this machine — no more requests this run');
            return { leads: merged, added, asked, cached, pages, failed, byGroup };
          }
          break;
        }
        if (answer.asked) asked += 1;
        else cached += 1;
        pages += 1;
        for (const business of nominatimBusinesses(answer.rows, city, term, group.label)) {
          const incoming = osmLead(business, city, state, seenAt, 'Nominatim');
          incoming.source = 'directory';
          incoming.sources = [{ url: business.osmUrl, title: 'Nominatim · OpenStreetMap', seenAt }];
          if (merged.some((lead) => duplicateReason(lead, incoming) !== null)) continue;
          const key = addressKey(incoming);
          if (key && knownAddresses.has(key)) continue;
          if (key) knownAddresses.add(key);
          merged.push(incoming);
          added += 1;
          byGroup[group.id] = (byGroup[group.id] ?? 0) + 1;
        }
        // A short page is the last page: no point asking for another.
        if (answer.rows.length < cfg.limit) break;
      }
    }
  }
  return { leads: merged, added, asked, cached, pages, failed, byGroup };
}
