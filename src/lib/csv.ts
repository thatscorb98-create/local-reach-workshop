import type { Lead } from './types';

export function parseCsv(text: string): { headers: string[]; rows: string[][] } {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const src = text.replace(/^\uFEFF/, '');

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        quoted = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch !== '\r') {
      field += ch;
    }
  }
  if (field.length || row.length) {
    row.push(field);
    rows.push(row);
  }

  const clean = rows.filter((r) => r.some((c) => c.trim() !== ''));
  const headers = (clean.shift() ?? []).map((h) => h.trim());
  return { headers, rows: clean };
}

export const csvFields = [
  { key: 'business', label: 'Business name', required: true, hints: ['business', 'name', 'company'] },
  { key: 'category', label: 'Category', hints: ['category', 'type', 'industry'] },
  { key: 'neighborhood', label: 'Neighbourhood', hints: ['neighborhood', 'neighbourhood', 'area', 'city'] },
  { key: 'address', label: 'Address', hints: ['address', 'street'] },
  { key: 'phone', label: 'Phone', hints: ['phone', 'tel', 'mobile'] },
  { key: 'email', label: 'Email', hints: ['email', 'e-mail', 'mail'] },
  { key: 'websiteUrl', label: 'Website URL', hints: ['website', 'url', 'site', 'web'] },
  { key: 'googleReviews', label: 'Google review count', hints: ['review count', 'reviews', 'google reviews'] },
  { key: 'googleRating', label: 'Google rating', hints: ['rating', 'stars', 'google rating'] },
  { key: 'unansweredReviews', label: 'Unanswered reviews', hints: ['unanswered', 'unreplied', 'no reply'] },
  { key: 'distanceMiles', label: 'Distance (miles)', hints: ['distance', 'miles', 'mi'] },
] as const;

export type CsvFieldKey = (typeof csvFields)[number]['key'];

export function autoMap(headers: string[]): Record<string, string> {
  const map: Record<string, string> = {};
  for (const field of csvFields) {
    const found = headers.find((h) => field.hints.some((hint) => h.toLowerCase().replace(/[^a-z]/g, '').includes(hint.replace(/[^a-z]/g, ''))));
    if (found) map[field.key] = found;
  }
  return map;
}

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48) || crypto.randomUUID();

function num(value: string | undefined, fallback: number): number {
  const n = Number((value ?? '').replace(/[^0-9.]/g, ''));
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export function leadsFromCsv(
  rows: string[][],
  headers: string[],
  mapping: Record<string, string>,
): { leads: Lead[]; skipped: number } {
  const leads: Lead[] = [];
  let skipped = 0;
  const idx = (key: CsvFieldKey) => headers.indexOf(mapping[key] ?? '');

  for (const row of rows) {
    const get = (key: CsvFieldKey) => {
      const i = idx(key);
      return i >= 0 ? (row[i] ?? '').trim() : '';
    };
    const business = get('business');
    if (!business) {
      skipped++;
      continue;
    }
    const websiteUrl = get('websiteUrl');
    const reviews = Math.round(num(get('googleReviews'), 0));
    const unanswered = Math.min(Math.round(num(get('unansweredReviews'), 0)), reviews);
    const rating = num(get('googleRating'), 0);
    leads.push({
      id: `csv-${slug(business)}`,
      business,
      category: get('category') || 'local business',
      neighborhood: get('neighborhood') || '',
      address: get('address') || '',
      distanceMiles: num(get('distanceMiles'), 6),
      ...(get('phone') ? { phone: get('phone') } : {}),
      ...(get('email')
        ? { email: get('email'), emailStatus: 'unverified' as const, emailReason: 'Imported from a CSV. Check it before any send.' }
        : {}),
      hoursListed: false,
      website: websiteUrl ? { status: 'ok', url: websiteUrl } : { status: 'none' },
      google: {
        reviews,
        rating,
        verified: false,
        photos: 0,
        categoryMedianReviews: Math.max(reviews, 20),
        unansweredReviews: unanswered,
      },
      social: { platforms: [], lastPostDays: null, known: false },
      branding: { logo: false, photos: 0 },
      sources: [],
      fetchedAt: new Date().toISOString(),
      source: 'csv',
      status: 'new',
      followUps: 0,
      notes: [],
      builds: [],
    });
  }
  return { leads, skipped };
}
