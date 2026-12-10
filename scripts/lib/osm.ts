// OpenStreetMap is the no-key map source. It lists real businesses with a name,
// a phone and often a website, and it needs no account or key.
//
// Stage 8 hardens it three ways:
//   1. Several Overpass endpoints are tried in order. A 502, a 504, a timeout,
//      an error page or an empty answer moves the run to the next endpoint, and
//      the first one is retried once after a wait.
//   2. Each city is split into a 3 by 3 grid of small boxes, so one answer holds
//      fewer rows and is less likely to be cut off.
//   3. Every box answer is cached on disk (data/osm-cache). A repeat run never
//      asks again for the same box.
//
// It never invents a fact: a shop without a website tag has an unknown website,
// not "no website". The Overpass boxes are switched off in config/sources.json
// because they answered 502, 504 and 429 to this machine.
import path from 'node:path';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { rulesConfig } from '../../src/lib/rules';
import { duplicateReason, normalizeName, normalizePhone } from './leadQuality';
import { root } from './env.mjs';
import type { Lead } from '../../src/lib/types';

const USER_AGENT = 'local-reach-workshop/2.0 (lead finder; thatscorb98@gmail.com)';
const MAX_ELEMENTS = 200;
const GRID = 3;
const ATTEMPT_TIMEOUT_MS = 20_000;
const RETRY_WAIT_MS = 12_000;

// Tried in this order. A mirror that answers with a ban or an error page is
// skipped for the rest of the run.
export const ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.nchc.org.tw/api/interpreter',
];

const CACHE_DIR = path.join(root, 'data', 'osm-cache');
const GEO_CACHE = path.join(root, 'data', 'city-boxes.json');

// Tag value to the category the shop sells. Only categories we work in.
const TAGS: Record<string, string> = {
  bakery: 'Bakeries',
  hairdresser: 'Salons',
  beauty: 'Salons',
  barber: 'Barbers',
  pet_grooming: 'Pet grooming',
  pet: 'Pet care',
  car_repair: 'Auto repair',
  tyres: 'Auto repair',
  tattoo: 'Tattoo',
  dry_cleaning: 'Cleaning',
  laundry: 'Cleaning',
  garden_centre: 'Landscaping',
  doityourself: 'Contractors',
  restaurant: 'Restaurants',
  cafe: 'Cafes',
  dentist: 'Dentists',
  veterinary: 'Pet care',
  pub: 'Restaurants',
  bar: 'Restaurants',
  plumber: 'Plumbers',
  electrician: 'Contractors',
  painter: 'Contractors',
  carpenter: 'Contractors',
  fitness_centre: 'Gyms',
  gym: 'Gyms',
};

const SELECTOR = [
  'nwr["shop"~"^(bakery|hairdresser|beauty|barber|pet_grooming|pet|car_repair|tyres|tattoo|dry_cleaning|laundry|garden_centre|doityourself)$"]',
  'nwr["amenity"~"^(restaurant|cafe|dentist|veterinary|pub|bar)$"]',
  'nwr["craft"~"^(plumber|electrician|painter|carpenter)$"]',
  'nwr["leisure"="fitness_centre"]',
].join('; ');

export interface OsmBusiness {
  name: string;
  category: string;
  website?: string;
  phone?: string;
  address?: string;
  osmUrl: string;
}

export interface Box {
  id: string;
  south: number;
  west: number;
  north: number;
  east: number;
}

function tagCategory(tags: Record<string, string>): string | undefined {
  for (const key of ['shop', 'amenity', 'craft', 'leisure']) {
    const value = tags[key];
    if (value && TAGS[value]) return TAGS[value];
  }
  return undefined;
}

function cleanPhone(raw?: string): string | undefined {
  if (!raw) return undefined;
  const first = raw.split(';')[0].trim();
  const digits = normalizePhone(first);
  return digits.length >= 7 && digits.length <= 15 ? first : undefined;
}

function cleanWebsite(raw?: string): string | undefined {
  const value = (raw ?? '').split(';')[0].trim();
  if (!/^https?:\/\/[a-z0-9.-]+\.[a-z]{2,}/i.test(value)) return undefined;
  return value.replace(/\/$/, '');
}

function chainName(name: string): boolean {
  const low = normalizeName(name);
  return rulesConfig.leadQuality.chainNames.some((chain) => low.includes(normalizeName(chain)));
}

// One map record to business facts. The city check lives here: when the record
// names a town, it must be this market's town. Exported for the Photon source.
export function businessFromTags(
  tags: Record<string, string>,
  ref: { type?: string; id?: number },
  city: string,
  // The trade term a Nominatim query asked for. OSM tags are broad (shop=yes,
  // amenity=restaurant), so the term gives the category when the tag does not.
  fallbackCategory?: string,
): OsmBusiness | null {
  const name = String(tags.name ?? '').trim();
  if (!name || name.length > 60) return null;
  const category = tagCategory(tags) ?? fallbackCategory ?? '';
  if (!category) return null;
  if (chainName(name)) return null;
  const town = String(tags['addr:city'] ?? '').trim();
  if (town && normalizeName(town) !== normalizeName(city)) return null;
  const website = cleanWebsite(tags.website ?? tags['contact:website']);
  const phone = cleanPhone(tags.phone ?? tags['contact:phone']);
  if (!website && !phone) return null;
  const address = [tags['addr:housenumber'], tags['addr:street']].filter(Boolean).join(' ').trim() || undefined;
  return {
    name,
    category,
    website,
    phone,
    address,
    osmUrl: `https://www.openstreetmap.org/${ref.type ?? 'node'}/${ref.id ?? ''}`,
  };
}

// Pure parser: one Overpass answer to business facts. Exported for the rule test.
export function osmBusinesses(json: unknown, city: string): OsmBusiness[] {
  const elements = (json as { elements?: { type?: string; id?: number; tags?: Record<string, string> }[] })?.elements ?? [];
  const out: OsmBusiness[] = [];
  const seen = new Set<string>();
  for (const element of elements) {
    const business = businessFromTags(element.tags ?? {}, element, city);
    if (!business) continue;
    const key = `${normalizeName(business.name)}|${city.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(business);
  }
  return out;
}

export function osmLead(business: OsmBusiness, city: string, state: string, seenAt: string, provider: string): Lead {
  const website: Lead['website'] = business.website
    ? { status: 'unknown', url: business.website }
    : { status: 'unknown' };
  return {
    id: `osm-${normalizeName(business.name).replace(/\s+/g, '-').slice(0, 40)}-${normalizeName(city).replace(/\s+/g, '-')}`,
    business: business.name,
    category: business.category,
    neighborhood: `${city}, ${state}`,
    country: 'United States',
    countryCode: 'US',
    currency: 'USD',
    phone: business.phone,
    address: business.address,
    website,
    google: {},
    social: { platforms: [], lastPostDays: null, known: false },
    branding: {},
    sources: [{ url: business.osmUrl, title: `OpenStreetMap · ${provider}`, seenAt }],
    fetchedAt: seenAt,
    source: 'osm',
    status: 'new',
    followUps: 0,
    notes: [],
    builds: [],
  };
}

function boxQuery(box: Box): string {
  const bbox = `${box.south},${box.west},${box.north},${box.east}`;
  return `[out:json][timeout:25];\n(\n  ${SELECTOR.replaceAll('nwr', `nwr(${bbox})`)};\n);\nout tags center ${MAX_ELEMENTS};`;
}

function looksLikeError(text: string): string | null {
  if (/^\s*</.test(text)) return 'endpoint returned a web page, not map data';
  try {
    const json = JSON.parse(text) as { error?: string; remark?: string };
    if (json.error) return String(json.error).slice(0, 120);
    if (json.remark && /error|timeout|out of memory|too many/i.test(json.remark)) return String(json.remark).slice(0, 120);
  } catch {
    return 'endpoint returned text that is not map data';
  }
  return null;
}

const dead = new Set<string>();
let retriedFirst = false;
let deadReason = '';

// True when every endpoint failed earlier in this run. Later boxes fail at once
// instead of waiting on the retry timer again.
export function mapUnavailable(): string | null {
  return deadReason || null;
}

// One box answer from the first endpoint that gives real map data.
export async function askOverpass(body: string): Promise<{ json: unknown; endpoint: string }> {
  if (deadReason) throw new Error(deadReason);
  const errors: string[] = [];
  let emptyAnswer: { json: unknown; endpoint: string } | null = null;
  for (let pass = 0; pass < 2; pass += 1) {
    for (const endpoint of ENDPOINTS) {
      if (dead.has(endpoint)) continue;
      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': USER_AGENT, accept: 'application/json' },
          body: `data=${encodeURIComponent(body)}`,
          signal: AbortSignal.timeout(ATTEMPT_TIMEOUT_MS),
        });
        const text = await res.text();
        if (!res.ok) {
          errors.push(`${new URL(endpoint).host} ${res.status}`);
          if (res.status === 502 || res.status === 504 || res.status === 429 || res.status === 403) dead.add(endpoint);
          continue;
        }
        const bad = looksLikeError(text);
        if (bad) {
          errors.push(`${new URL(endpoint).host}: ${bad}`);
          if (/banned|disabled|not available/i.test(bad)) dead.add(endpoint);
          continue;
        }
        const json = JSON.parse(text) as { elements?: unknown[] };
        if (!Array.isArray(json.elements)) {
          errors.push(`${new URL(endpoint).host}: no elements in the answer`);
          continue;
        }
        // An empty answer is not an error, but another endpoint is asked before
        // the box is accepted as empty.
        if (!json.elements.length) {
          emptyAnswer ??= { json, endpoint };
          errors.push(`${new URL(endpoint).host}: empty answer`);
          continue;
        }
        return { json, endpoint };
      } catch (err) {
        errors.push(`${new URL(endpoint).host}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    // Every endpoint answered with an empty box: the box really is empty, so
    // it is not a failure and no wait is needed.
    if (emptyAnswer && errors.every((e) => e.endsWith('empty answer'))) return emptyAnswer;
    // The first endpoint is retried once, after a wait, when every endpoint has
    // failed or answered nothing.
    if (pass === 0 && !retriedFirst) {
      retriedFirst = true;
      dead.clear();
      await new Promise((resolve) => setTimeout(resolve, RETRY_WAIT_MS));
    } else {
      break;
    }
  }
  if (emptyAnswer) return emptyAnswer;
  deadReason = `every map endpoint failed: ${errors.slice(0, 2).join(' · ') || 'no answer'}`;
  throw new Error(deadReason);
}

// The town's outer box: asked once from Nominatim and kept on disk.
interface CityBoxes {
  [key: string]: { south: number; west: number; north: number; east: number; fetchedAt: string };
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

export async function cityBounds(city: string, state: string): Promise<{ south: number; west: number; north: number; east: number }> {
  const key = `${normalizeName(city)}|${normalizeName(state)}`;
  const cache = (await readJson<CityBoxes>(GEO_CACHE)) ?? {};
  if (cache[key]) return cache[key];
  const query = encodeURIComponent(`${city}, ${state}, United States`);
  const res = await fetch(`https://nominatim.openstreetmap.org/search?q=${query}&format=json&limit=1`, {
    headers: { 'user-agent': USER_AGENT, accept: 'application/json' },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`Nominatim ${res.status}`);
  const rows = (await res.json()) as { boundingbox?: string[] }[];
  const box = rows[0]?.boundingbox;
  if (!box || box.length < 4) throw new Error(`no map box for ${city}`);
  const [south, north, west, east] = box.map(Number);
  const value = { south, west, north, east, fetchedAt: new Date().toISOString() };
  cache[key] = value;
  await writeJson(GEO_CACHE, cache);
  return value;
}

// Small boxes cut from the town box, so one answer holds fewer rows.
export function gridOf(city: string, state: string, b: { south: number; west: number; north: number; east: number }): Box[] {
  const boxes: Box[] = [];
  const latStep = (b.north - b.south) / GRID;
  const lonStep = (b.east - b.west) / GRID;
  for (let row = 0; row < GRID; row += 1) {
    for (let col = 0; col < GRID; col += 1) {
      boxes.push({
        id: `${normalizeName(city)}-${normalizeName(state)}-r${row}c${col}`,
        south: b.south + latStep * row,
        north: b.south + latStep * (row + 1),
        west: b.west + lonStep * col,
        east: b.west + lonStep * (col + 1),
      });
    }
  }
  return boxes;
}

interface BoxCache {
  id: string;
  city: string;
  state: string;
  fetchedAt: string;
  endpoint: string;
  empty: boolean;
  businesses: OsmBusiness[];
}

// One box: from the disk cache when it has been asked before, otherwise from
// the map. A cached box is never asked again.
export async function fetchOsmBox(box: Box, city: string, state: string): Promise<{ businesses: OsmBusiness[]; cached: boolean }> {
  const file = path.join(CACHE_DIR, `${box.id}.json`);
  const cached = await readJson<BoxCache>(file);
  if (cached && Array.isArray(cached.businesses)) return { businesses: cached.businesses, cached: true };
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const { json, endpoint } = await askOverpass(boxQuery(box));
      const businesses = osmBusinesses(json, city);
      await writeJson(file, {
        id: box.id,
        city,
        state,
        fetchedAt: new Date().toISOString(),
        endpoint,
        empty: businesses.length === 0,
        businesses,
      } satisfies BoxCache);
      return { businesses, cached: false };
    } catch (err) {
      lastError = err;
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

export interface MapRun {
  leads: Lead[];
  added: number;
  cities: string[];
  failed: string[];
  boxesAsked: number;
  boxesCached: number;
}

// Box by box, city by city, until the run has the leads it needs.
export async function topUpFromOsm(
  leads: Lead[],
  cities: { city: string; state: string }[],
  targetNewLeads: number,
  existingNew: number,
  seenAt: string,
  gapMs = 800,
): Promise<MapRun> {
  const merged = [...leads];
  let added = 0;
  let boxesAsked = 0;
  let boxesCached = 0;
  const used: string[] = [];
  const failed: string[] = [];
  for (const { city, state } of cities) {
    if (added + existingNew >= targetNewLeads) break;
    let boxes: Box[];
    try {
      boxes = gridOf(city, state, await cityBounds(city, state));
    } catch (err) {
      failed.push(`${city}: ${err instanceof Error ? err.message : String(err)}`);
      continue;
    }
    let cityAdded = 0;
    for (const box of boxes) {
      if (added + existingNew >= targetNewLeads) break;
      if (mapUnavailable()) break;
      try {
        const { businesses, cached } = await fetchOsmBox(box, city, state);
        if (cached) boxesCached += 1;
        else {
          boxesAsked += 1;
          await new Promise((resolve) => setTimeout(resolve, gapMs));
        }
        for (const business of businesses) {
          const incoming = osmLead(business, city, state, seenAt, 'OpenStreetMap');
          if (merged.some((lead) => duplicateReason(lead, incoming) !== null)) continue;
          merged.push(incoming);
          cityAdded += 1;
          added += 1;
        }
      } catch (err) {
        failed.push(`${city} ${box.id.split('-').slice(-1)[0]}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    used.push(`${city} ${cityAdded}`);
    if (mapUnavailable()) break;
  }
  return { leads: merged, added, cities: used, failed, boxesAsked, boxesCached };
}
