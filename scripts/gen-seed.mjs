// Builds 60 fictional Cleveland-area businesses for the demo data set.
// All names, addresses, phones and emails are invented. Phones use 555-01xx,
// emails use example.com. Run: npm run seed
import { writeFileSync, mkdirSync } from 'node:fs';

const neighbourhoods = [
  ['Ohio City', '44113', 0.6, 2.8],
  ['Tremont', '44113', 0.8, 3.2],
  ['Detroit-Shoreway', '44102', 1.6, 4.5],
  ['Edgewater', '44102', 3.0, 5.6],
  ['West Park', '44111', 5.0, 9.0],
  ['Kamms Corners', '44111', 7.0, 10.8],
  ['Old Brooklyn', '44109', 4.4, 9.8],
  ['Brooklyn Centre', '44109', 3.4, 6.2],
  ['Clark-Fulton', '44102', 2.2, 4.9],
  ['Stockyards', '44109', 3.0, 5.4],
  ['Slavic Village', '44105', 5.0, 8.5],
  ['Buckeye-Shaker', '44120', 7.0, 10.2],
  ['University Circle', '44106', 4.0, 6.5],
  ['Little Italy', '44106', 4.4, 6.8],
  ['Glenville', '44108', 7.0, 10.0],
  ['Collinwood', '44110', 10.0, 13.5],
  ['Lakewood', '44107', 4.5, 7.5],
  ['Cleveland Heights', '44118', 7.0, 10.5],
  ['Shaker Heights', '44120', 8.5, 12.0],
  ['South Euclid', '44121', 10.0, 13.8],
  ['Euclid', '44123', 12.0, 15.5],
  ['Parma', '44129', 8.0, 12.5],
  ['Rocky River', '44116', 8.0, 11.0],
  ['Brooklyn', '44144', 6.0, 9.5],
  ['Garfield Heights', '44125', 7.0, 11.0],
  ['Berea', '44017', 13.0, 17.0],
  ['Maple Heights', '44137', 10.0, 14.0],
  ['Fairview Park', '44126', 9.0, 12.5],
  ['University Heights', '44118', 9.0, 12.0],
  ['Bedford', '44146', 13.0, 17.0],
];

const streets = [
  'Lorain Ave', 'Detroit Ave', 'Madison Ave', 'Pearl Rd', 'Fulton Rd', 'Clark Ave',
  'Denison Ave', 'Mayfield Rd', 'Coventry Rd', 'Warren Rd', 'Bridge Ave', 'W 25th St',
  'W 117th St', 'Lee Rd', 'Euclid Ave', 'Cedar Rd', 'Memphis Ave', 'Ridge Rd',
  'Brookpark Rd', 'Harvard Ave', 'Buckeye Rd', 'St Clair Ave', 'E 185th St',
  'Bunts Rd', 'Detroit Rd', 'Northfield Rd', 'Sloane Ave', 'W 41st St',
];

const rows = [
  ['Alder & Ash Coffee', 'coffee shop', 0],
  ['Bramble Bakehouse', 'bakery', 1],
  ['Copper Kettle Diner', 'diner', 2],
  ['Fenn & Fold Vintage', 'vintage shop', 2],
  ['Nine Yards Nails', 'nail salon', 16],
  ['Harborline Bikes', 'bike shop', 3],
  ['Wicket & Wick Goods', 'gift shop', 4],
  ['Pearl Street Printworks', 'print shop', 0],
  ['The Larkspur Florist', 'florist', 17],
  ['Tinwell Roofing', 'roofer', 6],
  ['Marlowe Plumbing', 'plumber', 4],
  ['Casimir’s Deli', 'deli', 10],
  ['Second Shift Coffee', 'coffee shop', 8],
  ['Riverbend Yoga', 'yoga studio', 22],
  ['The Mended Sole', 'shoe repair', 16],
  ['Ferrous & Finch', 'hardware store', 0],
  ['Juniper Row Apothecary', 'gift shop', 1],
  ['Onyx Tattoo Parlor', 'tattoo studio', 2],
  ['Bellwether Barber Co.', 'barber shop', 16],
  ['Two Crows Bookshop', 'bookstore', 17],
  ['Salt & Timber', 'butcher', 5],
  ['Willow & Loom', 'home goods shop', 4],
  ['Northside Auto Care', 'auto repair shop', 8],
  ['The Hearthstone Bakery', 'bakery', 21],
  ['Metric Cycle Works', 'bike shop', 6],
  ['Lumen Photo Studio', 'photographer', 12],
  ['Daisy Chain Dog Grooming', 'dog groomer', 19],
  ['Hopwell Brewing', 'brewery', 0],
  ['The Paper Sparrow', 'stationery shop', 18],
  ['Gilhooley’s Corner', 'bar', 16],
  ['Verdant Interiors', 'plant shop', 2],
  ['Stone Arch Landscaping', 'landscaper', 21],
  ['Edgemont Electric', 'electrician', 20],
  ['Franny’s Fry House', 'takeout restaurant', 14],
  ['The Quiet Cup', 'tea house', 13],
  ['Harlan & Sons Tailoring', 'tailor', 17],
  ['Redtail Framing', 'framing studio', 22],
  ['Marigold Cleaners', 'dry cleaner', 16],
  ['Crooked River Ceramics', 'ceramics studio', 1],
  ['Bluebird Juice Bar', 'juice bar', 12],
  ['Anchor Point Pet Supply', 'pet supply store', 25],
  ['Sundial Diner', 'diner', 24],
  ['The Brass Tacks', 'hardware store', 10],
  ['Ridgewood Window & Glass', 'window repair', 21],
  ['Pink Slip Beauty Bar', 'beauty salon', 20],
  ['Hollis Avenue Deli', 'deli', 16],
  ['Cedar & Smoke BBQ', 'restaurant', 17],
  ['The Tiny Kiln', 'ceramics studio', 18],
  ['Larkfield Landscaping', 'landscaper', 27],
  ['West 41st Auto Body', 'auto body shop', 8],
  ['The Wren & Thimble', 'tailor', 1],
  ['Amberley Appliance Repair', 'appliance repair', 26],
  ['Fairmount Nails & Spa', 'nail salon', 17],
  ['The Cranberry Kitchen', 'cafe', 6],
  ['Slate Run Woodworks', 'carpenter', 29],
  ['The Good Turn Bike Co-op', 'bike shop', 0],
  ['Lakeview Grooming Co.', 'pet groomer', 3],
  ['Chapel Street Violins', 'music shop', 0],
  ['Sparrow & Vine', 'wine shop', 0],
  ['The Golden Hour Diner', 'diner', 15],
];

const targets = [
  ...Array(26).fill('website'),
  ...Array(15).fill('reviews'),
  ...Array(9).fill('social'),
  ...Array(10).fill('design'),
];

let seed = 20261210;
function rnd() {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const range = (min, max) => min + Math.floor(rnd() * (max - min + 1));
const oneDecimal = (min, max) => Math.round((min + rnd() * (max - min)) * 10) / 10;

const slug = (s) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’']/g, '')
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

const leads = rows.map(([business, category, nIdx], i) => {
  const [neighborhood, zip, dMin, dMax] = neighbourhoods[nIdx];
  const target = targets[i];

  let websiteStatus;
  if (target === 'website') {
    websiteStatus = pick(['none', 'none', 'none', 'broken']);
  } else {
    websiteStatus = pick(['ok', 'ok', 'ok', 'ok', 'outdated', 'not_mobile']);
  }

  const reviews = target === 'reviews' ? range(6, 46) : range(3, 96);
  const rating = oneDecimal(3.5, 4.7);
  const unanswered =
    target === 'reviews' ? Math.min(reviews, range(3, 9)) : Math.min(reviews, range(0, 2));
  const median = range(18, 74);

  let platforms;
  let lastPostDays;
  if (target === 'social') {
    if (rnd() < 0.55) {
      platforms = [];
      lastPostDays = null;
    } else {
      platforms = pick([['Instagram', 'Facebook'], ['Facebook'], ['Instagram']]);
      lastPostDays = range(95, 240);
    }
  } else if (target === 'design') {
    platforms = ['Instagram', 'Facebook'];
    lastPostDays = range(3, 24);
  } else {
    platforms = pick([['Instagram', 'Facebook'], ['Instagram'], ['Facebook'], ['Facebook', 'Instagram']]);
    lastPostDays = range(4, 85);
  }

  const photos = target === 'design' && rnd() < 0.5 ? range(2, 7) : range(8, 34);
  const logo = target === 'design' ? rnd() < 0.5 : true;
  const verified = rnd() > 0.18;
  const hoursListed = rnd() > 0.12;
  const hasEmail = rnd() > 0.08;
  const generic = hasEmail && rnd() < 0.12;
  const email = hasEmail ? `${generic ? pick(['info', 'hello', 'contact']) : slug(business).slice(0, 22)}@example.com` : undefined;
  const phone = rnd() > 0.15 ? `${rnd() < 0.7 ? '216' : '440'}-555-01${String(10 + (i % 89)).padStart(2, '0')}` : undefined;
  const distance = Math.round((dMin + rnd() * (dMax - dMin)) * 10) / 10;

  return {
    id: slug(business),
    business,
    category,
    neighborhood,
    address: `${range(1200, 8900)} ${pick(streets)}, ${zip}`,
    distanceMiles: distance,
    ...(phone ? { phone } : {}),
    ...(email ? { email } : {}),
    hoursListed,
    website:
      websiteStatus === 'none'
        ? { status: 'none' }
        : {
            status: websiteStatus,
            url: `${slug(business).replaceAll('-', '')}.example.com`,
          },
    google: {
      reviews,
      rating,
      verified,
      photos,
      categoryMedianReviews: median,
      unansweredReviews: unanswered,
    },
    social: { platforms, lastPostDays },
    branding: { logo, photos },
    source: 'sample',
    status: 'new',
    notes: [],
    builds: [],
  };
});

for (const lead of leads) {
  const noneWebsite = lead.website.status === 'none' || lead.website.status === 'broken';
  if (noneWebsite) continue;
  if (lead.google.unansweredReviews >= 3) continue;
  if (!lead.social.platforms.length || (lead.social.lastPostDays ?? 0) > 90) continue;
  if (!lead.branding.logo || lead.branding.photos < 8) continue;
  lead.branding.logo = false;
}

const out = {
  generatedAt: '2026-12-10',
  note: 'Sample data. Every business, address, phone and email here is fictional. Phones use the 555-01xx range and emails use example.com. Real Cleveland neighbourhoods are used to show distance.',
  leads,
};

mkdirSync('public/data', { recursive: true });
writeFileSync('public/data/leads.seed.json', `${JSON.stringify(out, null, 2)}\n`);
console.log(`Wrote ${leads.length} sample leads to public/data/leads.seed.json`);
