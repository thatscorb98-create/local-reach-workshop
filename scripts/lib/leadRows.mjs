// Maps between the app's Lead shape and the leads table in Supabase.
const numOrNull = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export function leadToRow(lead) {
  return {
    id: lead.id,
    business: lead.business,
    category: lead.category ?? '',
    neighborhood: lead.neighborhood ?? '',
    address: lead.address ?? null,
    distance_miles: numOrNull(lead.distanceMiles),
    phone: lead.phone ?? null,
    email: lead.email ?? null,
    hours_listed: typeof lead.hoursListed === 'boolean' ? lead.hoursListed : null,
    website_status: lead.website?.status ?? 'unknown',
    website_url: lead.website?.url ?? null,
    google_reviews: numOrNull(lead.google?.reviews),
    google_rating: numOrNull(lead.google?.rating),
    google_verified: typeof lead.google?.verified === 'boolean' ? lead.google.verified : null,
    google_photos: numOrNull(lead.google?.photos),
    google_category_median_reviews: numOrNull(lead.google?.categoryMedianReviews),
    google_unanswered_reviews: numOrNull(lead.google?.unansweredReviews),
    social_platforms: lead.social?.platforms ?? [],
    social_last_post_days: numOrNull(lead.social?.lastPostDays),
    social_known: Boolean(lead.social?.known),
    logo: typeof lead.branding?.logo === 'boolean' ? lead.branding.logo : null,
    branding_photos: numOrNull(lead.branding?.photos),
    sources: lead.sources ?? [],
    fetched_at: lead.fetchedAt ?? new Date().toISOString(),
    source: lead.source ?? 'search',
    status: lead.status ?? 'new',
    contacted_at: lead.contactedAt ?? null,
    last_sent_at: lead.lastSentAt ?? null,
    replied_at: lead.repliedAt ?? null,
    bounced_at: lead.bouncedAt ?? null,
    do_not_contact: Boolean(lead.doNotContact),
    follow_ups: lead.followUps ?? 0,
    updated_at: new Date().toISOString(),
  };
}

const num = (v) => {
  if (v === null || v === undefined || v === '') return undefined;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : undefined;
};

const setIf = (target, key, value) => {
  if (value !== undefined && value !== null) target[key] = value;
};

export function rowToLead(row) {
  let sources = [];
  try {
    const parsed = typeof row.sources === 'string' ? JSON.parse(row.sources) : row.sources;
    if (Array.isArray(parsed)) sources = parsed.filter((s) => s && typeof s.url === 'string');
  } catch {
    sources = [];
  }
  const lead = {
    id: row.id,
    business: row.business,
    category: row.category || 'local business',
    neighborhood: row.neighborhood || 'Cleveland',
    website: { status: row.website_status || 'unknown', ...(row.website_url ? { url: row.website_url } : {}) },
    google: {},
    social: { platforms: row.social_platforms ?? [], lastPostDays: row.social_last_post_days ?? null, known: Boolean(row.social_known) },
    branding: {},
    sources,
    fetchedAt: row.fetched_at ?? new Date().toISOString(),
    source: row.source || 'search',
    status: row.status || 'new',
    followUps: row.follow_ups ?? 0,
    notes: [],
    builds: [],
  };
  setIf(lead, 'address', row.address);
  setIf(lead, 'phone', row.phone);
  setIf(lead, 'email', row.email);
  setIf(lead, 'contactedAt', row.contacted_at);
  setIf(lead, 'lastSentAt', row.last_sent_at);
  setIf(lead, 'repliedAt', row.replied_at);
  setIf(lead, 'bouncedAt', row.bounced_at);
  if (row.do_not_contact) lead.doNotContact = true;
  setIf(lead, 'distanceMiles', num(row.distance_miles));
  if (typeof row.hours_listed === 'boolean') lead.hoursListed = row.hours_listed;
  setIf(lead.google, 'reviews', num(row.google_reviews));
  setIf(lead.google, 'rating', num(row.google_rating));
  if (typeof row.google_verified === 'boolean') lead.google.verified = row.google_verified;
  setIf(lead.google, 'photos', num(row.google_photos));
  setIf(lead.google, 'categoryMedianReviews', num(row.google_category_median_reviews));
  setIf(lead.google, 'unansweredReviews', num(row.google_unanswered_reviews));
  if (typeof row.logo === 'boolean') lead.branding.logo = row.logo;
  setIf(lead.branding, 'photos', num(row.branding_photos));
  return lead;
}
