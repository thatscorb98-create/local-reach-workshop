// Nominatim business search: the same free host that gives the city box, asked
// for one category at a time inside that box. It needs no key, it answers for a
// city by design, and extratags carries phone, website and opening hours.
//
// One request a second at most. Every answer is cached on disk
// (data/nominatim-cache), so a repeat run never asks the same question again.
// A record without a phone or a website is not a lead: there is no way to reach
// it. The website stays unknown when the record has none.
import path from 'node:path';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { businessFromTags, cityBounds, osmLead, type OsmBusiness } from './osm';
import { duplicateReason, normalizeName, normalizePhone } from './leadQuality';
import { root } from './env.mjs';
import type { Lead } from '../../src/lib/types';

const USER_AGENT = 'local-reach-workshop/1.0 (lead finder; thatscorb98@gmail.com)';
const ENDPOINT = 'https://nominatim.openstreetmap.org/search';
const CACHE_DIR = path.join(root, 'data', 'nominatim-cache');
const MIN_GAP_MS = 1100;

export interface NominatimRow {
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

// Pure parser: one Nominatim answer to business facts in this town. A street or
// a building is not a business, so the category must be a shop, an amenity we
// work in, a craft or an office. Exported for the rule test.
export function nominatimBusinesses(rows: NominatimRow[], city: string, term: string): OsmBusiness[] {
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
    };
    const clean: Record<string, string> = {};
    for (const [key, value] of Object.entries(tags)) if (value) clean[key] = value;
    const business = businessFromTags(clean, { type: String(row.osm_type ?? 'node'), id: Number(row.osm_id) }, city);
    if (!business) continue;
    if (business.phone && normalizePhone(business.phone).length < 10) continue;
    const key = `${normalizeName(business.name)}|${city.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ...business, category: business.category || term });
  }
  return out;
}

export interface NominatimRun {
  leads: Lead[];
  added: number;
  asked: number;
  cached: number;
  failed: string[];
}

// Every category term for one town, inside the town box, until the run has the
// leads it needs.
export async function topUpFromNominatim(
  leads: Lead[],
  city: string,
  state: string,
  terms: string[],
  targetNewLeads: number,
  existingNew: number,
  seenAt: string,
): Promise<NominatimRun> {
  const merged = [...leads];
  const failed: string[] = [];
  let added = 0;
  let asked = 0;
  let cached = 0;
  let bounds: { south: number; west: number; north: number; east: number };
  try {
    bounds = await cityBounds(city, state);
  } catch (err) {
    return { leads: merged, added, asked, cached, failed: [`${city}: ${err instanceof Error ? err.message : String(err)}`] };
  }
  const viewbox = `${bounds.west},${bounds.north},${bounds.east},${bounds.south}`;
  for (const term of terms) {
    if (added + existingNew >= targetNewLeads) break;
    const file = path.join(CACHE_DIR, `${normalizeName(city).replace(/\s+/g, '-')}-${normalizeName(term).replace(/\s+/g, '-')}.json`);
    let rows = await readJson<NominatimRow[]>(file);
    if (rows) cached += 1;
    else {
      const url = `${ENDPOINT}?format=jsonv2&addressdetails=1&extratags=1&limit=50&bounded=1&viewbox=${viewbox}&q=${encodeURIComponent(term)}`;
      try {
        const res = await fetch(url, { headers: { 'user-agent': USER_AGENT, accept: 'application/json' }, signal: AbortSignal.timeout(30_000) });
        if (!res.ok) {
          failed.push(`${city} ${term}: Nominatim ${res.status}`);
          if (res.status === 403 || res.status === 429) {
            failed.push('nominatim blocked — no more requests this run');
            break;
          }
          continue;
        }
        rows = (await res.json()) as NominatimRow[];
        await writeJson(file, rows);
        asked += 1;
        await new Promise((resolve) => setTimeout(resolve, MIN_GAP_MS));
      } catch (err) {
        failed.push(`${city} ${term}: ${err instanceof Error ? err.message : String(err)}`);
        continue;
      }
    }
    for (const business of nominatimBusinesses(rows, city, term)) {
      const incoming = osmLead(business, city, state, seenAt, 'Nominatim');
      incoming.source = 'directory';
      incoming.sources = [{ url: business.osmUrl, title: 'Nominatim · OpenStreetMap', seenAt }];
      if (merged.some((lead) => duplicateReason(lead, incoming) !== null)) continue;
      merged.push(incoming);
      added += 1;
    }
  }
  return { leads: merged, added, asked, cached, failed };
}
