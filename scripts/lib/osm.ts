// OpenStreetMap is the no-key map source. It lists real businesses with a name,
// a phone and often a website, and it needs no account or key. This module turns
// one map answer into leads. It never invents a fact: a shop without a website
// tag has an unknown website, not "no website".
import { rulesConfig } from '../../src/lib/rules';
import { duplicateReason, normalizeName, normalizePhone } from './leadQuality';
import type { Lead } from '../../src/lib/types';

const USER_AGENT = 'local-reach-workshop/1.0 (lead finder; thatscorb98@gmail.com)';
const ENDPOINT = 'https://overpass-api.de/api/interpreter';
const MAX_ELEMENTS = 400;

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

const SELECTORS = [
  '["shop"~"^(bakery|hairdresser|beauty|barber|pet_grooming|pet|car_repair|tyres|tattoo|dry_cleaning|laundry|garden_centre|doityourself)$"]',
  '["amenity"~"^(restaurant|cafe|dentist|veterinary|pub|bar)$"]',
  '["craft"~"^(plumber|electrician|painter|carpenter)$"]',
  '["leisure"="fitness_centre"]',
].join(';\n  nwr(area.a)');

export interface OsmBusiness {
  name: string;
  category: string;
  website?: string;
  phone?: string;
  address?: string;
  osmUrl: string;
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

// Pure parser: one Overpass answer to business facts. Exported for the rule test.
export function osmBusinesses(json: unknown, city: string): OsmBusiness[] {
  const elements = (json as { elements?: { type?: string; id?: number; tags?: Record<string, string> }[] })?.elements ?? [];
  const out: OsmBusiness[] = [];
  const seen = new Set<string>();
  for (const element of elements) {
    const tags = element.tags ?? {};
    const name = String(tags.name ?? '').trim();
    if (!name || name.length > 60) continue;
    const category = tagCategory(tags);
    if (!category) continue;
    if (chainName(name)) continue;
    const website = cleanWebsite(tags.website ?? tags['contact:website']);
    const phone = cleanPhone(tags.phone ?? tags['contact:phone']);
    if (!website && !phone) continue;
    const key = `${normalizeName(name)}|${city.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const address = [tags['addr:housenumber'], tags['addr:street']].filter(Boolean).join(' ').trim() || undefined;
    out.push({
      name,
      category,
      website,
      phone,
      address,
      osmUrl: `https://www.openstreetmap.org/${element.type ?? 'node'}/${element.id ?? ''}`,
    });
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

function query(city: string, state: string): string {
  return `[out:json][timeout:45];
area["name"="${city}"]["boundary"="administrative"]["admin_level"="8"]->.a;
(
  nwr(area.a)${SELECTORS}["name"];
);
out tags center ${MAX_ELEMENTS};`;
}

export async function fetchOsmCity(city: string, state: string): Promise<OsmBusiness[]> {
  const res = await fetch(ENDPOINT, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': USER_AGENT, accept: 'application/json' },
    body: `data=${encodeURIComponent(query(city, state))}`,
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw new Error(`Overpass ${res.status}`);
  return osmBusinesses(await res.json(), city);
}

// One map request per city, spaced like every other request. Stops as soon as
// the run has the leads it needs.
export async function topUpFromOsm(
  leads: Lead[],
  cities: { city: string; state: string }[],
  targetNewLeads: number,
  existingNew: number,
  seenAt: string,
  gapMs = rulesConfig.search.delayMaxMs,
): Promise<{ leads: Lead[]; added: number; cities: string[]; failed: string[] }> {
  const merged = [...leads];
  let added = 0;
  const used: string[] = [];
  const failed: string[] = [];
  for (const { city, state } of cities) {
    if (added + existingNew >= targetNewLeads) break;
    try {
      const businesses = await fetchOsmCity(city, state);
      let cityAdded = 0;
      for (const business of businesses) {
        const incoming = osmLead(business, city, state, seenAt, 'OpenStreetMap');
        const dup = merged.findIndex((lead) => duplicateReason(lead, incoming) !== null);
        if (dup >= 0) continue;
        merged.push(incoming);
        cityAdded++;
      }
      added += cityAdded;
      used.push(`${city} ${cityAdded}`);
    } catch (err) {
      failed.push(`${city}: ${err instanceof Error ? err.message : String(err)}`);
    }
    await new Promise((resolve) => setTimeout(resolve, gapMs));
  }
  return { leads: merged, added, cities: used, failed };
}
