// Read-only Supabase client for the browser. The site uses it when
// VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are set at build time.
// The anon key may only SELECT (see supabase/schema.sql). Writes are done by
// the scheduler scripts with the service role key, which never reaches the page.
import type { Lead, LeadStatus, WebsiteStatus } from './types';

const URL_BASE = (import.meta.env.VITE_SUPABASE_URL ?? import.meta.env.SUPABASE_URL ?? '').trim().replace(/\/$/, '');
const ANON_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? import.meta.env.SUPABASE_ANON_KEY ?? '').trim();

export function supabaseConfigured(): boolean {
  return Boolean(URL_BASE && ANON_KEY);
}

interface LeadRow {
  id: string;
  business: string;
  category: string | null;
  neighborhood: string | null;
  country: string | null;
  country_code: string | null;
  currency: string | null;
  address: string | null;
  opened_at: string | null;
  distance_miles: number | string | null;
  phone: string | null;
  email: string | null;
  email_status: string | null;
  email_reason: string | null;
  email_source: string | null;
  contact_form: { url: string; fields: string[] } | string | null;
  social_page: { platform: string; url: string } | string | null;
  hours_listed: boolean | null;
  website_status: string | null;
  website_url: string | null;
  google_reviews: number | null;
  google_rating: number | string | null;
  google_verified: boolean | null;
  google_photos: number | null;
  google_category_median_reviews: number | null;
  google_unanswered_reviews: number | null;
  social_platforms: string[] | null;
  social_last_post_days: number | null;
  social_known: boolean | null;
  logo: boolean | null;
  branding_photos: number | null;
  sources: { url: string; title?: string; seenAt: string }[] | string | null;
  pages: { url: string; status: number | null; ok: boolean; fetchedAt: string; kind: string }[] | string | null;
  enrichment: Lead['enrichment'] | string | null;
  no_email_found: boolean | null;
  fetched_at: string | null;
  source: string | null;
  status: string | null;
  contacted_at: string | null;
  last_sent_at: string | null;
  replied_at: string | null;
  bounced_at: string | null;
  do_not_contact: boolean | null;
  follow_ups: number | null;
}

const num = (v: number | string | null | undefined): number | undefined => {
  if (v === null || v === undefined || v === '') return undefined;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : undefined;
};

const STATUSES: LeadStatus[] = ['new', 'contacted', 'replied', 'bounced', 'opted_out'];
const WEBSITE: WebsiteStatus[] = ['none', 'broken', 'outdated', 'not_mobile', 'ok', 'unknown'];

export function leadFromRow(row: LeadRow): Lead {
  let sources: Lead['sources'] = [];
  try {
    const parsed = typeof row.sources === 'string' ? JSON.parse(row.sources) : row.sources;
    if (Array.isArray(parsed)) {
      sources = parsed.filter((s) => s && typeof s.url === 'string').map((s) => ({ url: s.url, title: s.title, seenAt: s.seenAt ?? new Date().toISOString() }));
    }
  } catch {
    sources = [];
  }
  const status = STATUSES.includes(row.status as LeadStatus) ? (row.status as LeadStatus) : 'new';
  const website = WEBSITE.includes(row.website_status as WebsiteStatus) ? (row.website_status as WebsiteStatus) : 'unknown';
  let pages: NonNullable<Lead['pages']> = [];
  try {
    const parsed = typeof row.pages === 'string' ? JSON.parse(row.pages) : row.pages;
    if (Array.isArray(parsed)) pages = parsed.filter((p) => p && typeof p.url === 'string') as NonNullable<Lead['pages']>;
  } catch {
    pages = [];
  }
  let enrichment: Lead['enrichment'];
  try {
    const parsed = typeof row.enrichment === 'string' ? JSON.parse(row.enrichment) : row.enrichment;
    if (parsed && typeof parsed === 'object') enrichment = parsed as Lead['enrichment'];
  } catch {
    enrichment = undefined;
  }
  return {
    id: row.id,
    business: row.business,
    category: row.category ?? 'local business',
    neighborhood: row.neighborhood ?? '',
    ...(row.country ? { country: row.country } : {}),
    ...(row.country_code ? { countryCode: row.country_code } : {}),
    ...(row.currency ? { currency: row.currency as Lead['currency'] } : {}),
    ...(row.address ? { address: row.address } : {}),
    ...(row.opened_at ? { openedAt: row.opened_at } : {}),
    ...(pages.length ? { pages } : {}),
    ...(enrichment ? { enrichment } : {}),
    ...(num(row.distance_miles) !== undefined ? { distanceMiles: num(row.distance_miles) } : {}),
    ...(row.phone ? { phone: row.phone } : {}),
    ...(row.email ? { email: row.email } : {}),
    ...(row.email_status === 'verified' || row.email_status === 'unverified' ? { emailStatus: row.email_status } : {}),
    ...(row.email_reason ? { emailReason: row.email_reason } : {}),
    ...(row.email_source ? { emailSource: row.email_source } : {}),
    ...(row.contact_form ? { contactForm: typeof row.contact_form === 'string' ? JSON.parse(row.contact_form) : row.contact_form } : {}),
    ...(row.social_page ? { socialPage: typeof row.social_page === 'string' ? JSON.parse(row.social_page) : row.social_page } : {}),
    ...(row.hours_listed !== null ? { hoursListed: row.hours_listed } : {}),
    website: { status: row.website_url ? (website === 'unknown' ? 'unknown' : website) : website, ...(row.website_url ? { url: row.website_url } : {}) },
    google: {
      ...(num(row.google_reviews) !== undefined ? { reviews: num(row.google_reviews) } : {}),
      ...(num(row.google_rating) !== undefined ? { rating: num(row.google_rating) } : {}),
      ...(row.google_verified !== null ? { verified: row.google_verified } : {}),
      ...(num(row.google_photos) !== undefined ? { photos: num(row.google_photos) } : {}),
      ...(num(row.google_category_median_reviews) !== undefined ? { categoryMedianReviews: num(row.google_category_median_reviews) } : {}),
      ...(num(row.google_unanswered_reviews) !== undefined ? { unansweredReviews: num(row.google_unanswered_reviews) } : {}),
    },
    social: {
      platforms: row.social_platforms ?? [],
      lastPostDays: row.social_last_post_days ?? null,
      known: row.social_known ?? false,
    },
    branding: { ...(row.logo !== null ? { logo: row.logo } : {}), ...(num(row.branding_photos) !== undefined ? { photos: num(row.branding_photos) } : {}) },
    sources,
    fetchedAt: row.fetched_at ?? new Date().toISOString(),
    source: row.source === 'csv' ? 'csv' : row.source === 'supabase' ? 'supabase' : 'search',
    status,
    ...(row.contacted_at ? { contactedAt: row.contacted_at } : {}),
    ...(row.last_sent_at ? { lastSentAt: row.last_sent_at } : {}),
    ...(row.replied_at ? { repliedAt: row.replied_at } : {}),
    ...(row.bounced_at ? { bouncedAt: row.bounced_at } : {}),
    ...(row.do_not_contact ? { doNotContact: true } : {}),
    followUps: row.follow_ups ?? 0,
    notes: [],
    builds: [],
  };
}

export async function loadSupabaseLeads(): Promise<Lead[]> {
  const headers = { apikey: ANON_KEY, authorization: `Bearer ${ANON_KEY}`, accept: 'application/json' };
  let res = await fetch(`${URL_BASE}/rest/v1/leads?select=*&order=fetched_at.desc&limit=1000`, { headers });
  // An older table has no fetched_at column. Read it without the order rather
  // than fail the load.
  if (res.status === 400) res = await fetch(`${URL_BASE}/rest/v1/leads?select=*&limit=1000`, { headers });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Supabase ${res.status}${body ? `: ${body.slice(0, 160)}` : ''}`);
  }
  const rows = (await res.json()) as LeadRow[];
  if (!Array.isArray(rows)) throw new Error('Supabase returned an unexpected body.');
  return rows.filter((r) => r && r.business).map(leadFromRow);
}
