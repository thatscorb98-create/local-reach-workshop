#!/usr/bin/env node
// Optional live lead source. OFF by default. Needs GOOGLE_PLACES_API_KEY in .env.
// Writes public/data/leads.live.json, which the app merges on load and marks as live.
// Google Places does not return unanswered reviews, social profiles or a logo
// check, so those stay empty and score low. Verify a lead by hand before you
// write to it.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

if (existsSync(path.join(root, '.env'))) {
  const raw = await readFile(path.join(root, '.env'), 'utf8');
  for (const line of raw.split('\n')) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const eq = t.indexOf('=');
    if (eq < 0) continue;
    const key = t.slice(0, eq).trim();
    let value = t.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    if (key && process.env[key] === undefined) process.env[key] = value;
  }
}

const key = (process.env.GOOGLE_PLACES_API_KEY ?? '').trim();
if (!key) {
  console.error('No GOOGLE_PLACES_API_KEY in .env. The live source stays off. The app works without it.');
  process.exit(1);
}

const base = { lat: 41.4845, lng: -81.7047 }; // Ohio City, Cleveland

function milesBetween(a, b) {
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return Math.round(3958.8 * 2 * Math.asin(Math.sqrt(h)) * 10) / 10;
}

const categories = [
  'coffee shop', 'bakery', 'barber shop', 'auto repair shop', 'florist', 'hardware store',
  'restaurant', 'nail salon', 'bike shop', 'bookstore', 'dog groomer', 'dry cleaner',
  'plumber', 'electrician', 'roofer', 'yoga studio', 'gift shop', 'butcher',
];

const leads = [];
const seen = new Set();

for (const category of categories) {
  const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': key,
      'X-Goog-FieldMask':
        'places.id,places.displayName,places.formattedAddress,places.rating,places.userRatingCount,places.websiteUri,places.nationalPhoneNumber,places.photos,places.location',
    },
    body: JSON.stringify({ textQuery: `${category} in Cleveland, Ohio`, maxResultCount: 20 }),
  });
  if (!res.ok) {
    console.error(`${category}: Places returned ${res.status}: ${(await res.text()).slice(0, 200)}`);
    continue;
  }
  const data = await res.json();
  for (const place of data.places ?? []) {
    if (seen.has(place.id)) continue;
    seen.add(place.id);
    const reviews = place.userRatingCount ?? 0;
    const parts = String(place.formattedAddress ?? '').split(',');
    leads.push({
      id: `live-${place.id.replace(/[^a-zA-Z0-9]/g, '').slice(0, 18)}`,
      business: place.displayName?.text ?? 'Unknown business',
      category,
      neighborhood: parts[1]?.trim() || 'Cleveland',
      address: place.formattedAddress ?? 'Cleveland, OH',
      distanceMiles: place.location ? milesBetween(base, { lat: place.location.latitude, lng: place.location.longitude }) : 10,
      ...(place.nationalPhoneNumber ? { phone: place.nationalPhoneNumber } : {}),
      hoursListed: false,
      website: place.websiteUri ? { status: 'ok', url: place.websiteUri } : { status: 'none' },
      google: {
        reviews,
        rating: place.rating ?? 0,
        verified: false,
        photos: place.photos?.length ?? 0,
        categoryMedianReviews: 40,
        unansweredReviews: 0,
      },
      social: { platforms: [], lastPostDays: null },
      branding: { logo: false, photos: 0 },
      source: 'live',
      status: 'new',
      notes: [],
      builds: [],
    });
  }
  await new Promise((r) => setTimeout(r, 250));
}

await mkdir(path.join(root, 'public', 'data'), { recursive: true });
const out = {
  generatedAt: new Date().toISOString(),
  note: 'Live Google Places data. Unanswered reviews, social profiles and branding are not in the Places API, so they are empty. No email addresses come from this source.',
  leads,
};
await writeFile(path.join(root, 'public', 'data', 'leads.live.json'), `${JSON.stringify(out, null, 2)}\n`);
console.log(`Wrote ${leads.length} live leads to public/data/leads.live.json. Run a build to include them.`);
