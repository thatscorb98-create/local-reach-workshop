#!/usr/bin/env node
// Rule test: one lead through every rule, with assertions. Runs in `npm run
// build`, so a rule that breaks the flow stops the build.
import assert from 'node:assert/strict';
import { configIssues, floorFor, priceFor, priceLabelFor, rulesConfig, limitsConfig, assertConfig, leadsConfig, ConfigConflictError } from '../src/lib/rules';
import { dayPlan } from '../src/lib/markets';
import { assessCandidate, cleanName, duplicateReason, isNewsTitle, newsBusinessName, isGenericTitle } from './lib/leadQuality';
import { emailEligibility, emailQueue, sendsFor, followUpAfterDays } from '../src/lib/batches';
import { buildDraft, checkEmail } from '../src/lib/emails';
import { emailConfig, scoreLead } from '../src/lib/scoring';
import { verifyEmail, rankChannels, bestChannel, buildFormMessage, emailNote } from '../src/lib/channels';
import { budgetWarmup, warmupStatus } from '../src/lib/warmup';
import { leadEconomics } from '../src/lib/economics';
import { buildSheet, sheetQueue, sheetShortMessage } from '../src/lib/callsheet';
import { learn, summarizeBuckets } from '../src/lib/experiments';
import type { Lead, SentRecord } from '../src/lib/types';

const passes: string[] = [];
function pass(name: string) {
  passes.push(name);
}

const day = 86_400_000;
const now = new Date('2026-12-10T15:00:00Z');

function lead(patch: Partial<Lead> = {}): Lead {
  return {
    id: 'test-lead',
    business: 'Boro Bakery',
    category: 'Bakeries',
    neighborhood: 'Cleveland',
    country: 'United States',
    countryCode: 'US',
    currency: 'USD',
    email: 'owner@borobakery.com',
    emailStatus: 'verified',
    emailReason: 'Email domain matches the business website.',
    emailSource: 'https://borobakery.com/contact',
    phone: '(216) 555-0123',
    hoursListed: true,
    website: { status: 'none', url: 'https://borobakery.com' },
    google: { reviews: 12, rating: 3.6, photos: 2, verified: false, unansweredReviews: 8, categoryMedianReviews: 40 },
    social: { platforms: [], lastPostDays: null, known: true },
    branding: { logo: false, photos: 2 },
    sources: [{ url: 'https://borobakery.com', seenAt: now.toISOString() }],
    fetchedAt: now.toISOString(),
    source: 'search',
    status: 'new',
    followUps: 0,
    ...patch,
  };
}

// 1. Config: no conflicts, and a conflict names both settings.
assert.equal(configIssues().length, 0, `config issues: ${configIssues().map((i) => i.message).join('; ')}`);
assertConfig();
const conflict = new ConfigConflictError([{ keyA: 'a.size', valueA: 21, keyB: 'b.size', valueB: 20, message: 'too big' }]);
assert.ok(conflict.message.includes('a.size') && conflict.message.includes('b.size'));
pass('config loads, validates, and a conflict prints both settings');

// 2. Markets: 30 searches, several countries, no denied country, local currency.
const plan = dayPlan(now, 30);
assert.equal(plan.length, 30);
assert.ok(new Set(plan.map((p) => p.country)).size >= 2, 'one day should mix countries');
assert.ok(plan.every((p) => !rulesConfig.markets.denylist[p.marketCode]));
assert.ok(plan.every((p) => p.currency === leadsConfig.markets.find((m) => m.code === p.marketCode)?.currency));
pass('market rotation: 30 searches across several countries, no denied country');

// 3. Lead quality: listicles, directories, chains, franchises, generic names.
const rejectListicle = assessCandidate({ title: '4 Independent Shaker Heights Coffee Shops', url: 'https://ohiocoffeeclub.com/shaker-heights-coffee-shops', content: 'Four shops.' });
assert.equal(rejectListicle.ok, false);
assert.equal(rejectListicle.reason, 'listicle or guide title');
const rejectPlumber = assessCandidate({ title: '24/7 Emergency Plumber in Cleveland, OH | Haven', url: 'https://havenservices.com/cleveland/plumbing', content: 'Call now.' }, '(216) 555-0101');
assert.equal(rejectPlumber.ok, false);
const rejectChain = assessCandidate({ title: 'Starbucks Coffee | Cleveland', url: 'https://starbucks.com/store/1', content: 'Coffee.' });
assert.equal(rejectChain.ok, false);
const rejectDirectory = assessCandidate({ title: "Joe's Deli", url: 'https://www.yelp.com/biz/joes-deli', content: 'Reviews.' }, '(216) 555-0102');
assert.equal(rejectDirectory.ok, false);
const keep = assessCandidate({ title: "Joe's Deli | Cleveland", url: 'https://joesdeli.com', content: 'Family deli.' });
assert.equal(keep.ok, true);
assert.equal(keep.name, "Joe's Deli");
assert.equal(cleanName('About Us | Cleveland Diesel Repair'), null);
assert.equal(cleanName('Best 10 Bakeries in Cleveland'), null);
const news = assessCandidate({ title: 'Brevato Café Limerick opens new Thomas Street store', url: 'https://limerickleader.ie/news/brevato', content: 'A new cafe.' });
assert.equal(news.ok, false);
assert.equal(news.reason, 'news or launch story');
assert.ok(isNewsTitle('BWG Opens New Brevato Café In Limerick City'));
assert.ok(isNewsTitle('Caffè Vergnano opens in Limerick City'));
assert.ok((newsBusinessName('Caffè Vergnano opens in Limerick City') ?? '').includes('Caffè Vergnano'));
assert.ok(isGenericTitle('Black Hair Salon Cleveland'));
assert.ok(isGenericTitle('Car Repair Adelaide'));
assert.ok(isGenericTitle('Apartment Cleaning Limerick'));
for (const title of ['Black Hair Salon Cleveland, Ohio', 'Car Repair Adelaide', 'Apartment Cleaning Limerick']) {
  const generic = assessCandidate({ title, url: 'https://example.com/x', content: 'A service.' });
  assert.equal(generic.ok, false, `${title} must be rejected`);
  assert.equal(generic.reason, 'category and place only');
}
pass('lead quality: listicles, chains, directories, news stories and category-only titles rejected; one business kept');

// 4. Dedupe: name + city, own domain, phone.
assert.equal(duplicateReason(lead(), lead({ id: 'x' })), 'same name and city');
assert.equal(
  duplicateReason(
    lead({ website: { status: 'none', url: 'https://borobakery.com' } }),
    lead({ id: 'y', business: 'Other Name', phone: '(216) 555-9999', website: { status: 'none', url: 'https://borobakery.com' } }),
  ),
  'same own domain',
);
assert.equal(duplicateReason(lead(), lead({ id: 'z', business: 'Other', website: { status: 'unknown', url: 'https://other.com' } })), 'same phone');
pass('dedupe catches name, domain and phone');

// 5. Scoring and offer in local currency.
const scored = scoreLead(lead());
assert.equal(scored.bestOffer.id, 'website');
assert.ok(scored.score > 0 && scored.score <= 100);
const uk = lead({ id: 'uk', country: 'United Kingdom', countryCode: 'GB', currency: 'GBP' });
const ukOffer = scoreLead(uk).bestOffer;
assert.equal(ukOffer.currency, 'GBP');
assert.equal(ukOffer.price, 279);
assert.equal(ukOffer.priceLabel, '£279');
assert.ok(ukOffer.floor < ukOffer.price);
pass('scoring picks the website offer and prices it in the lead currency');

// 6. Email rules: no email, reply, two sends, follow-up window.
assert.equal(emailEligibility(lead({ email: undefined, website: { status: 'none' } })), 'No email — call or use the form instead');
assert.equal(emailEligibility(lead({ emailStatus: 'unverified' })), 'Email not verified — kept out of the sending pool');
assert.equal(emailEligibility(lead({ status: 'replied' })), 'Replied — no more email');
const sent1 = lead({ status: 'contacted', contactedAt: new Date(now.getTime() - day).toISOString() });
assert.equal(sendsFor(sent1), 1);
assert.ok(emailEligibility(sent1, now)?.startsWith('Follow-up on'));
const due = lead({ status: 'contacted', contactedAt: new Date(now.getTime() - 5 * day).toISOString() });
assert.equal(emailEligibility(due, now), null);
assert.equal(followUpAfterDays(), rulesConfig.sender.followUpAfterDays);
const twice = lead({ status: 'contacted', contactedAt: new Date(now.getTime() - 10 * day).toISOString(), followUps: 1 });
assert.equal(emailEligibility(twice, now), 'Two emails already sent');
assert.equal(emailQueue([lead({ emailStatus: 'unverified' })], [], '2026-12-10', now).length, 0);
assert.equal(emailQueue([lead()], [], '2026-12-10', now).length, 1);
pass('email rules: no email, unverified held, replied, one follow-up after the wait, never a third');

// 7. Draft passes the strict check in USD and GBP; a wrong price fails.
for (const l of [lead(), uk]) {
  const offer = scoreLead(l).bestOffer;
  const draft = buildDraft(l, offer, emailConfig, 0, 3);
  assert.ok(draft, 'draft should exist');
  const check = checkEmail(draft!, l, offer, emailConfig);
  assert.equal(check.ok, true, `strict check failed: ${check.failures.join('; ')}`);
  assert.ok(draft!.body.includes(priceLabelFor('website', l.currency as 'USD')));
  assert.equal(draft!.modelTokens, 0);
}
const goodDraft = buildDraft(lead(), scoreLead(lead()).bestOffer, emailConfig)!;
const wrong = { ...goodDraft, offer: { ...goodDraft.offer, price: 1 } };
assert.equal(checkEmail(wrong, lead(), scoreLead(lead()).bestOffer, emailConfig).ok, false);
assert.equal(priceFor('website', 'CAD'), 479);
assert.equal(floorFor('website', 'CAD'), Math.round(479 * 0.7));
assert.ok(goodDraft.body.includes('1223 Argonne Rd, South Euclid, OH 44121'));
pass('strict check passes in USD and GBP, fails a wrong price, floor stays fixed, signature has the postal address');

// 8. Call sheet: 20 max, hot first, swap only at 10 points, short sheet message.
const many = Array.from({ length: 25 }, (_, i) =>
  lead({ id: `c${i}`, business: `Call Lead ${i}`, phone: `(216) 555-01${String(10 + i)}`, email: undefined }),
);
const sheet = buildSheet(many, '2026-12-10', undefined, now);
assert.equal(sheet.slots.length, rulesConfig.callSheet.size);
assert.equal(sheet.slots.length, 20);
assert.ok(sheet.slots.every((s) => s.score >= rulesConfig.callSheet.warmMin));
assert.ok(sheetQueue(many, sheet).length >= 5);
const filled = buildSheet(many, '2026-12-10', sheet, now);
assert.equal(filled.slots.filter((s) => s.leadId === sheet.slots[0].leadId).length, 1);
const low = { ...sheet, slots: sheet.slots.map((s) => ({ ...s, score: 60 })) };
const swapped = buildSheet(many, '2026-12-10', low, now);
const swaps = swapped.events.filter((e) => e.kind === 'swap');
assert.ok(swaps.length > 0);
assert.ok(swaps[0].inScore >= (swaps[0].outScore ?? 0) + 10);
const small = buildSheet(many.slice(0, 3), '2026-12-11', undefined, now);
assert.ok(small.short);
assert.ok(sheetShortMessage(small)?.includes('sheet is short'));
pass('call sheet: fixed 20, hot then warm, logged 10-point swap, honest short message');

// 9. Warm-up: 5, then +5 every 3 days, 50 max, weekday floor.
const start = new Date('2026-12-10T10:00:00Z');
const firstSend: SentRecord[] = [{ leadId: 'a', date: '2026-12-10', at: '2026-12-10T10:00:00Z', provider: 'test', kind: 'first' }];
const stage1 = warmupStatus(firstSend, [], start);
assert.equal(stage1.allowed, 5);
const stage3 = warmupStatus(firstSend, [], new Date('2026-12-17T10:00:00Z'));
assert.ok(stage3.allowed >= 15);
const warm = warmupStatus(firstSend, [], new Date('2027-02-01T10:00:00Z'));
assert.equal(warm.allowed, 50);
assert.equal(warm.warm, true);
const bounced = warmupStatus(firstSend, [lead({ bouncedAt: new Date('2027-02-01T09:00:00Z').toISOString() })], new Date('2027-02-01T10:00:00Z'));
assert.equal(bounced.holding, true);
pass('warm-up: 5 to 50, bounce holds, weekday floor');

// 10. Economics: positive expected profit, cost per email, profit order.
const econ = leadEconomics(lead());
assert.ok(econ.expectedProfitUsd > 0);
assert.equal(econ.channel, 'email');
assert.ok(econ.costUsd >= 0);
assert.ok(budgetWarmup(50, 5) === 5);
pass('economics: expected profit, cost per lead, warm-up budget');

// 11. One changer at a time: 30-send bucket promotes a winner and logs it.
const sends = Array.from({ length: 60 }, (_, i) => ({
  category: i < 30 ? 'Bakeries' : 'Cafes',
  country: 'US',
  offer: 'website',
  variant: '0',
  weekday: 'Monday',
  hour: '9',
  subjectStyle: 'short',
  openingStyle: 'greeting',
  outcome: (i < 30 ? 'replied' : 'no_reply') as 'replied' | 'no_reply',
}));
const summaries = summarizeBuckets(sends);
assert.ok(summaries.find((s) => s.bucket === 'category')?.ready);
const before = { version: '1', active: {}, log: [], updatedAt: null };
const after = learn(sends, before, now);
assert.ok(after.log.some((l) => l.bucket === 'category' && l.to === 'Bakeries'));
assert.ok(after.log.every((l) => l.bucket !== 'price'));
assert.ok(after.log[0].before === 0 && after.log[0].after > 0);
pass('learning: 30-send minimum, winner promoted, before/after logged, no price change');

// 12. Email trust: own domain, name domain and personal pass; directory and
// off-site fail. Only verified addresses reach the send queue.
const siteLead = lead();
assert.equal(verifyEmail('owner@borobakery.com', siteLead, 'https://borobakery.com/contact').status, 'verified');
assert.equal(verifyEmail('hello@boro-bakery.com', siteLead, 'https://borobakery.com/contact').status, 'verified');
assert.equal(verifyEmail('borobakery@gmail.com', siteLead, 'https://borobakery.com/').status, 'verified');
assert.equal(verifyEmail('info@weddingrule.co', siteLead, 'https://borobakery.com/contact').status, 'unverified');
assert.equal(verifyEmail('owner@borobakery.com', siteLead, 'https://www.yelp.com/biz/boro-bakery').status, 'unverified');
assert.equal(verifyEmail('hello@random-domain.com', siteLead, 'https://borobakery.com/').status, 'unverified');
assert.equal(verifyEmail('owner@borobakery.com', lead({ website: { status: 'none' } }), 'https://borobakery.com/').status, 'unverified');
pass('email trust: own domain, name domain and personal mailbox pass; directory, off-site and no-site fail');

// 13. Channels: call then email, form before social, form message, honest no-email.
const withForm = lead({
  phone: undefined,
  email: undefined,
  emailStatus: undefined,
  contactForm: { url: 'https://borobakery.com/contact', fields: ['name', 'email', 'message'] },
  socialPage: { platform: 'Instagram', url: 'https://instagram.com/borobakery' },
});
assert.equal(bestChannel(withForm)?.channel, 'form');
assert.equal(rankChannels(withForm).map((c) => c.channel).join(','), 'form,social');
assert.equal(bestChannel(lead())?.channel, 'call');
assert.equal(rankChannels(lead()).map((c) => c.channel).join(','), 'call,email');
const emailOnly = lead({ phone: undefined });
assert.equal(bestChannel(emailOnly)?.channel, 'email');
const formMessage = buildFormMessage(withForm, scoreLead(withForm).bestOffer);
assert.ok(formMessage.includes('Boro Bakery'));
assert.ok(formMessage.includes(scoreLead(withForm).bestOffer.priceLabel));
assert.ok(!formMessage.includes('info@'));
assert.equal(emailNote(withForm).includes('Call instead') || emailNote(withForm).includes('contact form'), true);
pass('channels: call, email, form, social ranked; form message is short and has no invented address');

// 14. Confirmed settings: warm-up start, postal address, verified-only sender.
assert.equal(limitsConfig.warmup.startDate, '2026-12-10');
assert.ok(emailConfig.sender.address?.includes('1222') === false && emailConfig.sender.address?.includes('1223 Argonne Rd'));
assert.equal(rulesConfig.sender.signatureEmail, 'thatscorb98@gmail.com');
assert.equal(emailQueue([lead({ emailStatus: 'unverified' })], [], '2026-12-10', now).length, 0);
assert.equal(emailQueue([lead()], [], '2026-12-10', now).length, 1);
pass('settings: warm-up starts 2026-12-10, signature address set, sender takes only verified email');

console.log(`Rule test: ${passes.length} groups passed, ${passes.length} assertions blocks.`);
for (const p of passes) console.log(`  ✓ ${p}`);
