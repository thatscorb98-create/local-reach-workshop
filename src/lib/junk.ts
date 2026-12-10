// The junk gate. One place decides that a row is not a business, and the email
// queue, the call list and the finder all ask it. The rules live in
// config/junk.json, so tuning them needs no code change.
//
// What it rejects:
//   - a name that is a category or list page ("Home Bakeries in Cleveland",
//     "Commercial Cleaning Services in Cleveland, OH", "24-Hour Cleveland Plumber")
//   - a name that ends with ", OH" or is only a category and a city
//   - a website or email domain that is a directory, booking site, review site,
//     franchise portal or web builder
//   - a website or email domain that is a hospital or government system
//     (metrohealth.org, ccf.org, uhhospitals.org, clevelandclinic.org, .gov, .edu)
import junkJson from '../../config/junk.json';
import leadsJson from '../../config/leads.json';
import geoJson from '../../config/geo.json';
import type { Lead } from './types';

export interface JunkNameRule {
  id: string;
  reason: string;
  pattern: string;
  // When true, the name only matches if the words after in/near/at are a real
  // Ohio place. "Practice in Cleveland" matches; "Shears at Urban Kutz" does not.
  requirePlace?: boolean;
}

export interface JunkConfig {
  version: string;
  note?: string;
  nameRules: JunkNameRule[];
  categoryWords: string[];
  headWords: string[];
  stopWords: string[];
  placeWords?: string[];
  hostKinds: Record<string, string[]>;
  institutions: { domains: string[]; tlds: string[]; nameWords: string[] };
}

export function junkConfig(): JunkConfig {
  return junkJson as unknown as JunkConfig;
}

function normalize(text: string): string {
  return String(text ?? '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokensOf(text: string): string[] {
  const clean = normalize(text);
  return clean ? clean.split(' ') : [];
}

function hostOf(url: string | undefined): string {
  if (!url) return '';
  try {
    return new URL(url).hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    return '';
  }
}

function emailHost(email: string | undefined): string {
  const at = String(email ?? '').trim().toLowerCase();
  const idx = at.lastIndexOf('@');
  return idx > 0 ? at.slice(idx + 1).replace(/^www\./, '') : '';
}

function hostMatches(host: string, domain: string): boolean {
  const clean = domain.replace(/^www\./i, '').toLowerCase();
  return host === clean || host.endsWith(`.${clean}`);
}

// The place words a junk name may hold: the Ohio cities, the Greater Cleveland
// towns and the extra words in config/junk.json. A business name that starts
// with another city is a real name ("Phoenix Coffee" in Cleveland), so a city
// from another state is never used to call a name a category page.
let placeCache: Set<string> | null = null;
function placeWords(cfg: JunkConfig): Set<string> {
  if (placeCache) return placeCache;
  const set = new Set<string>();
  const add = (word: string) => {
    for (const token of tokensOf(word)) set.add(token);
  };
  const markets = (leadsJson as unknown as { markets?: { regions?: { state?: string; cities?: string[] }[] }[] }).markets ?? [];
  for (const market of markets)
    for (const region of market.regions ?? [])
      if (region.state === 'OH') for (const city of region.cities ?? []) add(city);
  for (const city of (geoJson as unknown as { greaterCleveland?: string[] }).greaterCleveland ?? []) add(city);
  for (const word of cfg.placeWords ?? []) add(word);
  placeCache = set;
  return set;
}

function isPlace(token: string, places: Set<string>): boolean {
  return places.has(token) || token === 'oh' || token === 'ohio';
}

// The words after the last in/near/at. True only when every one is an Ohio
// place name, so a real name like "SeeNells_Shears at Urban Kutz" is kept.
function tailIsPlace(name: string, lead: Lead, cfg: JunkConfig): boolean {
  const found = name.match(/\s(?:in|near|at)\s+(.+?)(?:,\s*(?:OH|Ohio))?\s*$/i);
  if (!found) return false;
  const places = placeWords(cfg);
  for (const cityToken of tokensOf(String(lead.neighborhood ?? '').split(',')[0] ?? '')) places.add(cityToken);
  const stop = new Set(cfg.stopWords.map(normalize));
  const tail = tokensOf(found[1]).filter((t) => !stop.has(t));
  return tail.length > 0 && tail.every((t) => isPlace(t, places));
}

function nameIsCategoryPage(name: string, lead: Lead, cfg: JunkConfig): string | null {
  const places = placeWords(cfg);
  for (const cityToken of tokensOf(String(lead.neighborhood ?? '').split(',')[0] ?? '')) places.add(cityToken);
  const stop = new Set(cfg.stopWords.map(normalize));
  const category = new Set(cfg.categoryWords.map(normalize));
  const head = new Set(cfg.headWords.map(normalize));

  // A trade word followed by "in <city>": "Home Bakeries in Cleveland".
  const inCity = name.match(/^(.+?)\s+(?:in|near|serving)\s+([^,]+?)(?:,\s*(?:OH|Ohio))?\s*$/i);
  if (inCity) {
    const headTokens = tokensOf(inCity[1]).filter((t) => !stop.has(t));
    const tailTokens = tokensOf(inCity[2]).filter((t) => !stop.has(t));
    const tailIsPlace = tailTokens.length > 0 && tailTokens.every((t) => isPlace(t, places));
    const headIsCategory =
      headTokens.length > 0 &&
      headTokens.every((t) => category.has(t) || head.has(t)) &&
      headTokens.some((t) => category.has(t) || head.has(t));
    if (tailIsPlace && headIsCategory) return 'category and city page';
  }

  // A name made only of category words and a city: "24-Hour Cleveland Plumber".
  const meaningful = tokensOf(name).filter((t) => !stop.has(t));
  if (meaningful.length >= 2) {
    const allGeneric = meaningful.every((t) => category.has(t) || isPlace(t, places));
    const hasCategory = meaningful.some((t) => category.has(t));
    if (allGeneric && hasCategory) return 'name is only a category and a city';
  }
  return null;
}

// The reason a row is junk, in plain words. null means the row may be used.
export function junkReason(lead: Lead, cfg: JunkConfig = junkConfig()): string | null {
  const name = String(lead.business ?? '').replace(/\s+/g, ' ').trim();
  if (!name) return 'no business name';

  for (const rule of cfg.nameRules) {
    let matched = false;
    try {
      matched = new RegExp(rule.pattern, 'i').test(name);
    } catch {
      // A bad pattern in config must not stop the gate.
    }
    if (!matched) continue;
    if (rule.requirePlace && !tailIsPlace(name, lead, cfg)) continue;
    return rule.reason;
  }

  const categoryReason = nameIsCategoryPage(name, lead, cfg);
  if (categoryReason) return categoryReason;

  const hosts = [hostOf(lead.website?.url), emailHost(lead.email)].filter(Boolean);
  for (const [kind, domains] of Object.entries(cfg.hostKinds)) {
    for (const host of hosts) {
      if (domains.some((d) => hostMatches(host, d))) return `${kind} site`;
    }
  }

  const institutions = cfg.institutions;
  for (const host of hosts) {
    if (institutions.domains.some((d) => hostMatches(host, d))) return 'hospital or government system';
    if (institutions.tlds.some((tld) => host.endsWith(tld.toLowerCase()))) return 'hospital or government system';
  }
  const normalizedName = normalize(name);
  for (const word of institutions.nameWords) {
    const needle = normalize(word);
    if (needle && normalizedName.includes(needle)) return 'public institution name';
  }

  return null;
}

export interface JunkTally {
  clean: Lead[];
  rejected: { lead: Lead; reason: string }[];
  counts: Record<string, number>;
}

// Split a list once, with a count per reason for the report.
export function junkTally(leads: Lead[], cfg: JunkConfig = junkConfig()): JunkTally {
  const clean: Lead[] = [];
  const rejected: { lead: Lead; reason: string }[] = [];
  const counts: Record<string, number> = {};
  for (const lead of leads) {
    const reason = junkReason(lead, cfg);
    if (reason) {
      rejected.push({ lead, reason });
      counts[reason] = (counts[reason] ?? 0) + 1;
    } else {
      clean.push(lead);
    }
  }
  return { clean, rejected, counts };
}
