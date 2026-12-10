// 36. The junk gate: a category page, a directory site and a hospital never
// reach the email queue or the call list, and the subject never doubles a place.
import assert from 'node:assert/strict';
import { pass } from './lib/testKit';
import { lead, now } from './lib/testKit';
import { junkReason } from '../src/lib/junk';
import { emailEligibility, emailRows, sendsPerRun } from '../src/lib/batches';
import { buildSheet, callSheetText } from '../src/lib/callsheet';
import { buildDraft, cleanSubject, fitSubject } from '../src/lib/emails';
import { varietyConfig } from '../src/lib/variety';
import { emailConfig, scoreLead } from '../src/lib/scoring';
import type { Lead } from '../src/lib/types';

const junkLead = (business: string, patch: Partial<Lead> = {}): Lead =>
  lead({ business, neighborhood: 'Cleveland, OH', ...patch });

// The five rows from the recovered store that must never be emailed or called.
const recovered: [string, Partial<Lead>, string][] = [
  ['Home Bakeries in Cleveland', {}, 'name ends with a city'],
  ['Commercial Cleaning Services in Cleveland, OH', {}, 'name ends with the state'],
  ['Lawn Care in Cleveland, OH', {}, 'name ends with the state'],
  ['24-Hour Cleveland Plumber', {}, 'name is only a category and a city'],
  [
    'Family Dental Care',
    {
      email: 'frontdesk@metrohealth.org',
      emailStatus: 'verified',
      website: { status: 'ok', url: 'https://www.metrohealth.org/dental' },
    },
    'hospital or government system',
  ],
];
for (const [business, patch, reason] of recovered) {
  const row = junkLead(business, patch);
  assert.equal(junkReason(row), reason, `${business}: ${junkReason(row)}`);
  assert.ok(String(emailEligibility(row, now)).startsWith('Junk gate:'), `${business} is held from email`);
  assert.equal(emailRows([row], [], '2026-12-10', {}).length, 0, `${business} is not in the email queue`);
}

// A directory, booking, review, franchise or builder domain is never a lead.
const byHost: [string, string][] = [
  ['https://www.yelp.com/biz/boro-bakery', 'directory site'],
  ['https://www.fresha.com/a/boro-bakery', 'booking site'],
  ['https://borobakery.wixsite.com/home', 'web builder site'],
  ['https://www.mcdonalds.com/us/en-us/location/oh.html', 'franchise site'],
];
for (const [url, reason] of byHost) {
  const row = junkLead('Boro Bakery', { website: { status: 'ok', url } });
  assert.equal(junkReason(row), reason, `${url}: ${junkReason(row)}`);
}

// The rows the owner added: a name that ends with a city, "near ... Ohio",
// maintenance pages, and recommendation lists.
const newPages: [string, string][] = [
  ['Dr. Changwon Ahn, Dentist, General Practice in Cleveland', 'name ends with a city'],
  ['Stay! Dog Daycare & Boarding Services In Cleveland Ohio', 'name ends with a city'],
  ['Lawn Maintenance', 'category page'],
  ['Recommended Hair Stylists', 'recommendation list page'],
];
for (const [business, reason] of newPages) {
  assert.equal(junkReason(junkLead(business)), reason, `${business}: ${junkReason(junkLead(business))}`);
}
assert.ok(junkReason(junkLead('Dog Boarding Near Berea Ohio')), 'a near-a-place name is rejected');
assert.equal(
  junkReason(junkLead('Dog Boarding Near Berea Ohio | Kennels')),
  'near a place, not a business',
  'the near-Ohio rule fires on its own',
);

// The extra business-listing, data-broker and list-blog hosts.
for (const host of [
  'npino.com',
  'npiprofile.com',
  'aql4u.com',
  'dogdog.org',
  'uslocalgyms.com',
  'urgentplumberspot.com',
  'justaskadam.com',
  'theclevelandbucketlist.com',
]) {
  assert.equal(
    junkReason(junkLead('Boro Bakery', { website: { status: 'ok', url: `https://www.${host}/boro-bakery` } })),
    'directory site',
    host,
  );
}

// A chain page is never treated as a small business.
for (const host of ['biggby.com', 'dutchbros.com', 'timhortons.com', 'sonicdrivein.com', 'arbys.com', 'popeyes.com']) {
  assert.equal(
    junkReason(junkLead('Boro Bakery', { website: { status: 'ok', url: `https://www.${host}/locations/oh` } })),
    'franchise site',
    host,
  );
}

// One send per run by default, so one cron run fits inside five minutes.
assert.equal(sendsPerRun(), 1, 'one email per run by default');
assert.equal(sendsPerRun(4), 4, '--limit 4 asks for four');
assert.equal(sendsPerRun(0, 3), 3, 'BATCH_LIMIT still works');

// A hospital or government domain on the email side is enough.
assert.equal(
  junkReason(junkLead('Boro Bakery', { email: 'clerk@city.cleveland.oh.gov' })),
  'hospital or government system',
);
assert.equal(
  junkReason(junkLead('Boro Bakery', { website: { status: 'ok', url: 'https://case.edu/entrepreneurship' } })),
  'hospital or government system',
);

// A real business is not touched: its own name, its own domain, a family
// practice with no big-system domain, and a name that only looks generic.
assert.equal(
  junkReason(junkLead('SeeNells_Shears at Urban Kutz', { website: { status: 'ok', url: 'https://urbankutzbarbershop.com' } })),
  null,
  'a name that ends "at" a person or shop name is not a city page',
);
assert.equal(junkReason(lead()), null, 'Boro Bakery on its own domain is clean');
assert.equal(junkReason(junkLead('Family Dental Care')), null, 'a local Family Dental Care is a business, not a hospital');
assert.equal(junkReason(junkLead('Abo’s Grill')), null, 'a name with a place-free trade is clean');
assert.equal(junkReason(junkLead('West Park Animal Hospital', { website: { status: 'ok', url: 'https://westparkanimal.com' } })), null);
// Two real rows from the store that once looked like junk: a city from another
// state in the name, and a name that starts with "Top".
assert.equal(
  junkReason(junkLead('Phoenix Coffee', { website: { status: 'ok', url: 'https://phoenixcoffee.com' } })),
  null,
  'a city from another state is not a category page',
);
assert.equal(
  junkReason(junkLead('Top of the Line', { website: { status: 'ok', url: 'https://topofthelinebarbers.com' } })),
  null,
  'a name that starts with Top is a business',
);
assert.equal(junkReason(junkLead('Top 10 Plumbers Cleveland', { website: { status: 'ok', url: 'https://topplumbers.example' } })), 'list, guide or near me page');

// The call list never holds a junk row.
const clean = lead({ id: 'clean-cafe', business: 'Sarita', neighborhood: 'Cleveland, OH' });
const sheet = buildSheet([junkLead('Home Bakeries in Cleveland', { id: 'junk-row' }), clean], '2026-12-10');
assert.equal(sheet.slots.some((slot) => slot.leadId === 'junk-row'), false);
assert.ok(!callSheetText(sheet, [clean]).includes('Home Bakeries'));

// The subject bug: the city is never added to a name that already holds it.
const homeLead = lead({ id: 'home-bakeries', business: 'Home Bakeries in Cleveland', neighborhood: 'Cleveland, OH' });
assert.equal(cleanSubject('Home Bakeries in Cleveland in Cleveland', homeLead), 'Home Bakeries in Cleveland');
assert.equal(fitSubject('Home Bakeries in Cleveland in Cleveland', homeLead, 60), 'Home Bakeries in Cleveland');
assert.equal(fitSubject('About Home Bakeries in Cleveland', homeLead, 60), 'About Home Bakeries in Cleveland');
assert.equal(
  fitSubject('A note about Boro Bakery in Cleveland', lead(), 60),
  'A note about Boro Bakery in Cleveland',
  'a place is added once when the name does not hold it',
);

// No configured subject adds the city, and none can double it.
const subjects = varietyConfig().subjects;
assert.ok(subjects.some((s) => s.startsWith('About {{business}}')), 'an About <business> subject is available');
assert.equal(subjects.filter((s) => s.includes('{{neighborhood}}')).length, 0, 'no subject template adds the city');
for (const template of subjects) {
  const filled = template.replaceAll('{{business}}', homeLead.business).replaceAll('{{neighborhood}}', homeLead.neighborhood);
  const out = fitSubject(filled, homeLead, emailConfig.checks.subjectMaxLength);
  assert.ok(!/cleveland\s+in\s+cleveland/i.test(out), `doubled place in "${out}"`);
  assert.ok((out.toLowerCase().match(/cleveland/g) ?? []).length <= 1, `city twice in "${out}"`);
}

// The real writer path: a draft for that name never doubles the place.
const draft = buildDraft({ ...homeLead, category: 'Bakeries', email: 'owner@homebakeries.com' }, scoreLead(homeLead).bestOffer, emailConfig, 0, 3, []);
assert.ok(draft, 'a draft is written');
assert.ok(!/cleveland\s+in\s+cleveland/i.test(draft!.subject), `draft subject "${draft!.subject}"`);

pass('junk gate: category pages, directory, booking, franchise, builder and hospital rows are never emailed or called, and no subject doubles a place');
