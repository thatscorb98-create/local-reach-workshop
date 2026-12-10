// The second keyless source. Photon is an open geocoder over OpenStreetMap: a
// plain GET returns real businesses in a map box, with the town name on each
// one. It respects the city because every feature carries properties.city, and
// the finder keeps only features whose town matches the market.
//
// Photon does not carry phone or website tags, so each candidate is read once
// from the public OpenStreetMap API (api.openstreetmap.org, no key). Both
// answers are cached on disk: a repeat run never asks for the same box or the
// same record again.
//
// Directory pages (Yellow Pages, Cylex, Chamber of Commerce, Brownbook) answer
// 403 to this machine, so this open map API is the second source that works.
import path from 'node:path';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { businessFromTags, cityBounds, osmLead, type OsmBusiness } from './osm';
import { duplicateReason, normalizeName } from './leadQuality';
import { root } from './env.mjs';
import type { Lead } from '../../src/lib/types';

const USER_AGENT = 'local-reach-workshop/1.0 (lead finder; thatscorb98@gmail.com)';
const PHOTON = 'https://photon.komoot.io/api/';
const OSM_API = 'https://api.openstreetmap.org/api/0.6';

const CACHE_DIR = path.join(root, 'data', 'photon-cache');
const TAG_CACHE = path.join(root, 'data', 'osm-tag-cache');
const MAX_LOOKUPS_PER_CITY = 60;

// One plain search term per category we work in.
const TERMS = [
  'bakery',
  'hairdresser',
  'barber',
  'restaurant',
  'cafe',
  'dentist',
  'car repair',
  'pet grooming',
  'pet shop',
  'plumber',
  'electrician',
  'roofer',
  'hvac',
  'cleaning service',
  'auto repair',
  'tattoo',
  'laundry',
  'veterinary',
  'gym',
];

interface PhotonFeature {
  properties?: {
    osm_type?: string;
    osm_id?: number;
    name?: string;
    street?: string;
    housenumber?: string;
    postcode?: string;
    city?: string;
    state?: string;
    countrycode?: string;
    osm_key?: string;
    osm_value?: string;
  };
  geometry?: { coordinates?: [number, number] };
}

export interface PhotonCandidate {
  type: string;
  id: number;
  name: string;
  city: string;
  osmKey: string;
  osmValue: string;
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

// Pure parser: one Photon answer to candidates in this town. Exported for tests.
export function photonCandidates(json: unknown, city: string): PhotonCandidate[] {
  const features = (json as { features?: PhotonFeature[] })?.features ?? [];
  const out: PhotonCandidate[] = [];
  const seen = new Set<string>();
  for (const feature of features) {
    const p = feature.properties ?? {};
    const name = String(p.name ?? '').trim();
    if (!name) continue;
    // The city check: the town on the feature must be the market town.
    if (normalizeName(String(p.city ?? '')) !== normalizeName(city)) continue;
    if (normalizeName(String(p.state ?? '')).length === 0) continue;
    const type = String(p.osm_type ?? '').toLowerCase();
    const id = Number(p.osm_id);
    if (!type || !Number.isFinite(id)) continue;
    const ref = `${type}/${id}`;
    if (seen.has(ref)) continue;
    seen.add(ref);
    out.push({
      type,
      id,
      name,
      city: String(p.city ?? ''),
      osmKey: String(p.osm_key ?? ''),
      osmValue: String(p.osm_value ?? ''),
    });
  }
  return out;
}

function typeName(letter: string): 'node' | 'way' | 'relation' {
  if (letter === 'w') return 'way';
  if (letter === 'r') return 'relation';
  return 'node';
}

async function elementTags(candidate: PhotonCandidate): Promise<Record<string, string> | null> {
  const type = typeName(candidate.type);
  const file = path.join(TAG_CACHE, `${type}-${candidate.id}.json`);
  const cached = await readJson<{ tags: Record<string, string> }>(file);
  if (cached) return cached.tags;
  const res = await fetch(`${OSM_API}/${type}/${candidate.id}.json`, {
    headers: { 'user-agent': USER_AGENT, accept: 'application/json' },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) return null;
  const json = (await res.json()) as { elements?: { tags?: Record<string, string> }[] };
  const tags = json.elements?.[0]?.tags ?? {};
  await writeJson(file, { tags, fetchedAt: new Date().toISOString() });
  return tags;
}

// One town: ask Photon once per term inside the town box, keep the town's own
// businesses, then read the phone and website tags for each one.
export async function fetchPhotonCity(city: string, state: string): Promise<{ businesses: OsmBusiness[]; asked: number; cached: number }> {
  const bounds = await cityBounds(city, state);
  const bbox = `${bounds.west},${bounds.south},${bounds.east},${bounds.north}`;
  const lat = (bounds.north + bounds.south) / 2;
  const lon = (bounds.east + bounds.west) / 2;
  const candidates = new Map<string, PhotonCandidate>();
  let asked = 0;
  let cached = 0;
  for (const term of TERMS) {
    const file = path.join(CACHE_DIR, `${normalizeName(city).replace(/\s+/g, '-')}-${normalizeName(term).replace(/\s+/g, '-')}.json`);
    let json = await readJson<unknown>(file);
    if (json) cached += 1;
    else {
      const url = `${PHOTON}?q=${encodeURIComponent(term)}&limit=50&bbox=${bbox}&lat=${lat}&lon=${lon}`;
      const res = await fetch(url, { headers: { 'user-agent': USER_AGENT, accept: 'application/json' }, signal: AbortSignal.timeout(25_000) });
      if (!res.ok) throw new Error(`Photon ${res.status}`);
      json = await res.json();
      await writeJson(file, json);
      asked += 1;
      await new Promise((resolve) => setTimeout(resolve, 800));
    }
    for (const candidate of photonCandidates(json, city)) {
      candidates.set(`${candidate.type}/${candidate.id}`, candidate);
    }
  }

  const businesses: OsmBusiness[] = [];
  let lookups = 0;
  for (const candidate of [...candidates.values()].slice(0, MAX_LOOKUPS_PER_CITY)) {
    try {
      const tags = await elementTags(candidate);
      lookups += 1;
      await new Promise((resolve) => setTimeout(resolve, 300));
      if (!tags) continue;
      const business = businessFromTags({ ...tags, name: tags.name ?? candidate.name }, { type: typeName(candidate.type), id: candidate.id }, city);
      if (business) businesses.push(business);
    } catch {
      // One unreadable record never stops the town.
    }
  }
  if (lookups) asked += 1;
  return { businesses, asked, cached };
}

export interface PhotonRun {
  leads: Lead[];
  added: number;
  cities: string[];
  failed: string[];
  recordsRead: number;
}

// Town by town until the run has the leads it needs. Dedupe is the same one
// the rest of the finder uses: name + town, own domain, phone.
export async function topUpFromPhoton(
  leads: Lead[],
  cities: { city: string; state: string }[],
  targetNewLeads: number,
  existingNew: number,
  seenAt: string,
): Promise<PhotonRun> {
  const merged = [...leads];
  const used: string[] = [];
  const failed: string[] = [];
  let added = 0;
  let recordsRead = 0;
  for (const { city, state } of cities) {
    if (added + existingNew >= targetNewLeads) break;
    try {
      const { businesses } = await fetchPhotonCity(city, state);
      recordsRead += businesses.length;
      let cityAdded = 0;
      for (const business of businesses) {
        const incoming: Lead = osmLead(business, city, state, seenAt, 'Photon · OpenStreetMap');
        incoming.source = 'directory';
        incoming.sources = [{ url: business.osmUrl, title: 'Photon · OpenStreetMap', seenAt }];
        if (merged.some((lead) => duplicateReason(lead, incoming) !== null)) continue;
        merged.push(incoming);
        cityAdded += 1;
        added += 1;
      }
      used.push(`${city} ${cityAdded}`);
    } catch (err) {
      failed.push(`${city}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return { leads: merged, added, cities: used, failed, recordsRead };
}
