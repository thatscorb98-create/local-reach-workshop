// Real-business filter. A search result becomes a lead only when it is clearly
// one business: a name and a place, plus its own domain, its own listing page
// or a phone. Listicles, directories, chains, franchises and generic page titles
// are rejected.
import { leadsConfig, rulesConfig } from '../../src/lib/rules';

export const quality = rulesConfig.leadQuality;

export interface Candidate {
  title: string;
  url: string;
  content: string;
}

export interface Assessment {
  ok: boolean;
  reason: string;
  name?: string;
  host: string;
  ownDomain: boolean;
  socialPage: boolean;
}

const titlePatterns = quality.rejectTitlePatterns.map((p) => new RegExp(p, 'i'));
const newsPatterns = quality.newsTitlePatterns.map((p) => new RegExp(p, 'i'));
const namePatterns = quality.rejectNamePatterns.map((p) => new RegExp(p, 'i'));
const genericWords = new Set(quality.genericTitleWords.map((w) => w.toLowerCase()));
const commaArea = new RegExp(quality.commaAreaPattern);
const aggregatorPaths = quality.aggregatorPathPatterns;

const allCities = leadsConfig.markets.flatMap((m) => m.regions.flatMap((r) => r.cities));
const citySet = new Set(allCities.map((c) => c.toLowerCase()));

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    return '';
  }
}

export function pathOf(url: string): string {
  try {
    return new URL(url).pathname.toLowerCase();
  } catch {
    return '';
  }
}

export function isDirectoryHost(host: string): boolean {
  const h = host.replace(/^www\./i, '').toLowerCase();
  return leadsConfig.directoryHosts.some((d) => {
    const clean = d.replace(/^www\./i, '').toLowerCase();
    return h === clean || h.endsWith(`.${clean}`) || h.includes(clean);
  });
}

function isSocialHost(host: string): boolean {
  return quality.socialHosts.some((d) => host === d || host.endsWith(`.${d}`));
}

function isListingHost(host: string): boolean {
  return quality.listingHosts.some((d) => host === d || host.endsWith(`.${d}`));
}

function isChain(name: string): boolean {
  const low = name.toLowerCase();
  return quality.chainNames.some((chain) => low.includes(chain));
}

export function normalizeName(name: string): string {
  return name
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’]/g, '')
    .replace(/\b(llc|inc|inc\.|ltd|limited|corp|co|company|the)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizePhone(phone?: string): string {
  const digits = String(phone ?? '').replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('1')) return digits.slice(1);
  return digits;
}

export function domainOf(lead: { website?: { url?: string } }): string {
  const url = lead.website?.url;
  return url ? hostOf(url) : '';
}

export function isNewsTitle(title: string): boolean {
  return newsPatterns.some((re) => re.test(String(title ?? '')));
}

// The business named in a launch story. Used only to search for it later; the
// article title itself never becomes a lead name.
export function newsBusinessName(title: string): string | null {
  const text = String(title ?? '').replace(/\s+/g, ' ').trim();
  const afterNew = text.match(/\b(?:opens?|opening|launches?|launching)\s+(?:a\s+)?new\s+(.+?)\s+(?:in|at|on)\b/i);
  if (afterNew) return afterNew[1].replace(/[.,;:]+$/, '').trim();
  const beforeVerb = text.match(/^(.+?)\s+(?:opens?|opening|launches?|launching|announc(?:e|es|ed)|celebrat(?:e|es|ed)|expands?)\b/i);
  if (beforeVerb) return beforeVerb[1].replace(/[.,;:]+$/, '').trim();
  return null;
}

// A title that is only category words and a place is not a business name:
// "Car Repair Adelaide", "Apartment Cleaning Limerick", "Black Hair Salon".
export function isGenericTitle(name: string): boolean {
  const words = normalizeName(name)
    .split(' ')
    .filter((w) => w && !['the', 'and', 'of', 'for', 'in', 'at', 'near', 'me'].includes(w));
  const cityWords = new Set(allCities.flatMap((c) => normalizeName(c).split(' ')));
  const kept = words.filter((w) => !cityWords.has(w) && !['ohio', 'oh', 'usa', 'us', 'uk', 'ireland', 'australia', 'zealand', 'new', 'city', 'county', 'nsw', 'vic', 'qld'].includes(w));
  if (!kept.length) return true;
  return kept.every((w) => genericWords.has(w));
}

function placeFromTitle(title: string): string | null {
  const afterIn = title.match(/\bin\s+([A-Z][\w .'’-]+?)(?:\s*[|–—-]|$)/);
  if (afterIn) return afterIn[1].trim().replace(/,\s*[A-Z]{2,}$/, '');
  return null;
}

// Cleans a result title down to a business name. Returns null when the title
// is a list, a guide, a page label or a location sentence.
export function cleanName(title: string): string | null {
  const segment = String(title ?? '')
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => String.fromCharCode(parseInt(code, 16)))
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .split(/\s+[|–—]\s+|\s+-\s+|·/)[0]
    .replace(/["“”]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/[.,;:]+$/, '')
    .trim();
  if (!segment) return null;

  let name = segment
    .replace(/^(about us|about|welcome to|home page|home|the official site of)\s*[:|-]?\s*/i, '')
    .replace(/\s+[-–—]\s+.*$/, '')
    .trim();

  const place = placeFromTitle(name);
  if (place && (citySet.has(place.toLowerCase()) || leadsConfig.markets.some((m) => m.country.toLowerCase() === place.toLowerCase()))) {
    name = name.replace(/\s+in\s+.+$/i, '').trim();
  }
  name = name.replace(/\s*,\s*(OH|Ohio|USA|US|Canada|UK|England|Australia|NZ)$/i, '').trim();

  if (!/[a-z]/i.test(name)) return null;
  if (name.length < 2 || name.length > 70) return null;
  if (name.split(/\s+/).length > quality.nameMaxWords) return null;
  if (/^\d/.test(name)) return null;
  if (name.includes('?')) return null;
  if ((name.match(/,/g) ?? []).length >= 2) return null;
  if (commaArea.test(name)) return null;
  if (titlePatterns.some((re) => re.test(segment))) return null;
  if (namePatterns.some((re) => re.test(name))) return null;
  if (isChain(name)) return null;

  return name;
}

export function assessCandidate(candidate: Candidate, phone?: string): Assessment {
  const host = hostOf(candidate.url);
  const path = pathOf(candidate.url);
  const fail = (reason: string): Assessment => ({ ok: false, reason, host, ownDomain: false, socialPage: false });

  if (!host) return fail('bad url');
  const title = String(candidate.title ?? '');
  const content = String(candidate.content ?? '');
  if (newsPatterns.some((re) => re.test(title))) return fail('news or launch story');
  if (titlePatterns.some((re) => re.test(title))) return fail('listicle or guide title');
  if (!title.trim()) return fail('no title');

  const name = cleanName(title);
  if (!name) return fail('not a business name');
  if (isGenericTitle(name)) return fail('category and place only');

  if (isDirectoryHost(host)) {
    // A business's own social page can be its listing page, but the page name
    // must match the business name.
    if (!isSocialHost(host)) return fail('directory host');
    const words = normalizeName(name).split(' ').filter((w) => w.length > 2);
    const slug = path.replace(/[^a-z0-9]/g, '');
    if (!words.length || !words.some((w) => slug.includes(w.slice(0, Math.min(w.length, 12))))) return fail('social page does not match the name');
  }
  if (isChain(name)) return fail('national chain');
  if (quality.franchiseWords.some((w) => content.toLowerCase().includes(w))) return fail('franchise or multi-location page');
  const locations = content.match(/\b(\d{1,3})\s+(?:locations|stores|branches)\b/i);
  if (locations && Number(locations[1]) > quality.maxLocations) return fail('more than five locations');

  const ownDomain = !isDirectoryHost(host) && !isSocialHost(host);
  const socialPage = isSocialHost(host);
  if (aggregatorPaths.some((p) => path.includes(p)) && !isListingHost(host)) return fail('aggregator page');

  const onlyOwnSurface = host && (ownDomain || socialPage || isListingHost(host));
  if (!onlyOwnSurface && !isDirectoryHost(host)) {
    // Unlisted host with no phone cannot be confirmed as one business.
    if (normalizePhone(phone).length < quality.minPhoneDigits) return fail('no own site or phone');
  }
  if (isDirectoryHost(host) && !phone) return fail('directory page without a phone');

  return { ok: true, reason: 'one business', name, host, ownDomain: ownDomain || isListingHost(host), socialPage };
}

export interface DedupeFields {
  business: string;
  neighborhood?: string;
  countryCode?: string;
  phone?: string;
  website?: { url?: string };
}

export function businessKey(lead: DedupeFields): string {
  const city = String(lead.neighborhood ?? '').toLowerCase();
  const country = String(lead.countryCode ?? '').toLowerCase();
  return `${normalizeName(lead.business)}|${city}|${country}`;
}

export function duplicateReason(a: DedupeFields, b: DedupeFields): string | null {
  if (businessKey(a) === businessKey(b)) return 'same name and city';
  const domainA = domainOf(a);
  const domainB = domainOf(b);
  if (domainA && domainA === domainB && !isDirectoryHost(domainA)) return 'same own domain';
  const phoneA = normalizePhone(a.phone);
  const phoneB = normalizePhone(b.phone);
  if (phoneA.length >= quality.minPhoneDigits && phoneA === phoneB) return 'same phone';
  return null;
}
