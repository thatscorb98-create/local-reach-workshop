import assert from 'node:assert/strict';
import { buildDraft } from '../src/lib/emails';
import { emailConfig, scoreLead } from '../src/lib/scoring';
import { demoSentence, demoUrlFor } from '../src/lib/channels';
import { emailEligibility } from '../src/lib/batches';
import { noDraftReason, offersForObservation, pickVariety, tradeGroupFor, varietyConfig } from '../src/lib/variety';
import type { Lead } from '../src/lib/types';
import { lead, pass } from './lib/testKit';

// 31. The offer must answer the observation. The list of offers per observation
// lives in config/email.json -> variety.observationOffers, so a logo (design)
// offer can never answer missing opening hours.
const hoursLead: Lead = lead({
  id: 'hours-lead',
  category: 'Auto repair',
  website: { status: 'ok', url: 'https://beaulieuautocenter.com' },
  hoursListed: false,
  google: { reviews: 20, rating: 4.5, photos: 3, unansweredReviews: 1 },
  social: { platforms: ['Instagram'], lastPostDays: 5, known: true },
  enrichment: {
    timeoutMs: 10000,
    maxPages: 3,
    cacheHours: 24,
    requestGapMs: 1200,
    paths: ['/', '/contact'],
    maxEmailsPerLead: 2,
    maxPhonesPerLead: 2,
    oldCopyrightYears: 3,
    ignoreEmails: [],
    ignoreEmailsLocal: [],
    contactForm: true,
    https: true,
    mobileViewport: true,
    oldCopyright: false,
  } as Lead['enrichment'],
});

assert.equal(offersForObservation('no-hours').includes('design'), false, 'design does not answer missing hours');
assert.deepEqual(offersForObservation('no-hours'), ['website']);
const hoursPick = pickVariety(hoursLead);
assert.ok(hoursPick, 'a draft pick is offered for missing hours');
assert.equal(hoursPick!.observation.id, 'no-hours');
assert.equal(hoursPick!.variety.offer, 'website', 'missing hours gets the website offer, not a logo set');
const hoursDraft = buildDraft(hoursLead, scoreLead(hoursLead).bestOffer, emailConfig, 0, 3, []);
assert.ok(hoursDraft, 'the hours lead gets a draft');
assert.equal(hoursDraft!.offer.id, 'website');
assert.ok(!hoursDraft!.body.includes('logo'), 'the body does not offer a logo set');

// Every observation that lists an offer answers it, and the list comes from config.
for (const [observation, offers] of Object.entries(varietyConfig().observationOffers)) {
  assert.ok(Array.isArray(offers), `${observation} has a list`);
  if (observation === 'no-hours' || observation === 'no-website' || observation === 'page-failed') {
    assert.ok(!offers.includes('design'), `${observation} never pairs with the design set`);
  }
}

// If a config list is empty, no draft is built and the reason names it.
const saved = varietyConfig().observationOffers['no-hours'];
varietyConfig().observationOffers['no-hours'] = [];
const blocked = buildDraft(hoursLead, scoreLead(hoursLead).bestOffer, emailConfig, 0, 3, []);
assert.equal(blocked, null, 'no matching offer means no draft');
assert.ok(noDraftReason(hoursLead).includes('no-hours'), noDraftReason(hoursLead));
varietyConfig().observationOffers['no-hours'] = saved;

// 32. A category that matches no trade group gets no group, no demo and no draft.
const oddLead: Lead = lead({
  id: 'odd-lead',
  business: 'Cleveland Marine Surveys',
  category: 'Marine surveyor',
  website: { status: 'ok', url: 'https://clevelandmarinesurveys.com' },
  email: 'hello@clevelandmarinesurveys.com',
  emailStatus: 'verified',
  hoursListed: true,
});
assert.equal(tradeGroupFor(oddLead), '', 'no fallback to retail');
assert.equal(demoUrlFor(oddLead), '', 'no demo link');
assert.equal(demoSentence(oddLead), '', 'no demo sentence');
assert.equal(buildDraft(oddLead, scoreLead(oddLead).bestOffer, emailConfig, 0, 3, []), null, 'no draft');
assert.ok(noDraftReason(oddLead).includes('matches no trade group'), noDraftReason(oddLead));
assert.ok((emailEligibility(oddLead) ?? '').includes('No trade group'), String(emailEligibility(oddLead)));

// Home trades map to home services, never retail.
assert.equal(tradeGroupFor(lead({ category: 'Roofing' })), 'home');
assert.equal(tradeGroupFor(lead({ category: 'Residential roofers' })), 'home');
assert.equal(tradeGroupFor(lead({ category: 'home services' })), 'home');
assert.equal(tradeGroupFor(lead({ category: 'Plumbers' })), 'home');

pass('offer answers the fact: config lists the offers per observation, an empty list means no draft, and an unmatched category gets no group, no demo and no email');
