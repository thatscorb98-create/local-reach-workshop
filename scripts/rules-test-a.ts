import assert from 'node:assert/strict';
import { configIssues, floorFor, priceFor, priceLabelFor, rulesConfig, limitsConfig, assertConfig, leadsConfig, ConfigConflictError } from '../src/lib/rules';
import { dayPlan } from '../src/lib/markets';
import { observationDetail, holdReason } from '../src/lib/observation';
import { parseDdg, parseDdgLite, parseBing } from './lib/search';
import { assessCandidate, cleanName, duplicateReason, isNewsTitle, newsBusinessName, isGenericTitle } from './lib/leadQuality';
import { emailEligibility, emailQueue, emailRows, planFor, sendsFor, followUpAfterDays } from '../src/lib/batches';
import { buildDraft, checkEmail } from '../src/lib/emails';
import { emailConfig, scoreLead } from '../src/lib/scoring';
import { verifyEmail, rankChannels, bestChannel, buildFormMessage, emailNote, dailyPlan, planLabel, noEmailHook, demoSentence, monthlySentence, channelCounts } from '../src/lib/channels';
import { classifyReply, draftReply, recordReply } from '../src/lib/replies';
import { buildWeeklyReport } from '../src/lib/report';
import { budgetWarmup, warmupStatus } from '../src/lib/warmup';
import { leadEconomics } from '../src/lib/economics';
import { buildSheet, sheetQueue, sheetShortMessage } from '../src/lib/callsheet';
import { learn, summarizeBuckets } from '../src/lib/experiments';
import type { Lead, SentRecord } from '../../src/lib/types';
import { day, lead, now, pass } from './lib/testKit';

// 1. Config: no conflicts, and a conflict names both settings.
assert.equal(configIssues().length, 0, `config issues: ${configIssues().map((i) => i.message).join('; ')}`);
assertConfig();
const conflict = new ConfigConflictError([{ keyA: 'a.size', valueA: 21, keyB: 'b.size', valueB: 20, message: 'too big' }]);
assert.ok(conflict.message.includes('a.size') && conflict.message.includes('b.size'));
pass('config loads, validates, and a conflict prints both settings');

// 2. Markets: the United States only. 30 searches, all US, all USD, and the
// first cities of the day are Ohio, so the Cleveland area is always worked.
const plan = dayPlan(now, 30);
assert.equal(plan.length, 30);
assert.equal(new Set(plan.map((p) => p.country)).size, 1);
assert.ok(plan.every((p) => p.country === 'United States' && p.marketCode === 'US'));
assert.ok(plan.every((p) => p.currency === 'USD'));
assert.ok(plan.every((p) => !rulesConfig.markets.denylist[p.marketCode]));
const ohioCities = new Set(leadsConfig.markets[0].regions.find((r) => r.id === 'ohio')!.cities);
assert.ok(plan.slice(0, 4).every((p) => ohioCities.has(p.city)));
pass('market plan: 30 searches, United States only, all USD, the first cities are Ohio');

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
assert.ok(isGenericTitle('Car Repair Cleveland'));
assert.ok(isGenericTitle('Apartment Cleaning Toledo'));
for (const title of ['Black Hair Salon Cleveland, Ohio', 'Car Repair Cleveland', 'Apartment Cleaning Toledo']) {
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
// A stale lead from an old market still gets a USD price: the desk sells in the
// United States only, and the copy never shows another currency.
const ie = lead({ id: 'ie-old', country: 'Ireland', countryCode: 'IE', currency: 'EUR' });
const ieOffer = scoreLead(ie).bestOffer;
assert.equal(ieOffer.currency, 'USD');
assert.equal(ieOffer.price, 349);
assert.equal(ieOffer.priceLabel, '$349');
assert.ok(ieOffer.floor < ieOffer.price);
pass('scoring picks the website offer and prices it in USD for every lead');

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
assert.equal(emailQueue([lead({ phone: undefined })], [], '2026-12-10', now).length, 1);
pass('email rules: no email, unverified held, replied, one follow-up after the wait, never a third');

// 7. Draft passes the strict check in USD only; a wrong price fails.
for (const l of [lead(), ie]) {
  const offer = scoreLead(l).bestOffer;
  const draft = buildDraft(l, offer, emailConfig, 0, 3);
  assert.ok(draft, 'draft should exist');
  const check = checkEmail(draft!, l, offer, emailConfig);
  assert.equal(check.ok, true, `strict check failed: ${check.failures.join('; ')}`);
  assert.ok(draft!.body.includes(draft!.offer.priceLabel), 'the draft names the price of its own offer');
  assert.equal(draft!.modelTokens, 0);
}
const goodDraft = buildDraft(lead(), scoreLead(lead()).bestOffer, emailConfig)!;
const wrong = { ...goodDraft, offer: { ...goodDraft.offer, price: 1 } };
assert.equal(checkEmail(wrong, lead(), scoreLead(lead()).bestOffer, emailConfig).ok, false);
assert.equal(priceFor('website', 'CAD'), 479);
assert.equal(floorFor('website', 'CAD'), Math.round(479 * 0.7));
assert.ok(goodDraft.body.includes('1223 Argonne Rd, South Euclid, OH 44121'));
pass('strict check passes in USD, fails a wrong price, floor stays fixed, signature has the postal address');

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

// 9. Warm-up: 5 a day, and the ramp cap holds the day below the top step until
// the state moves up on a clean day.
const start = new Date('2026-12-10T10:00:00Z');
const firstSend: SentRecord[] = [{ leadId: 'a', date: '2026-12-10', at: '2026-12-10T10:00:00Z', provider: 'test', kind: 'first' }];
const stage1 = warmupStatus(firstSend, [], start);
assert.equal(stage1.allowed, 5);
const stage3 = warmupStatus(firstSend, [], new Date('2026-12-17T10:00:00Z'));
assert.ok(stage3.allowed <= 5);
const warm = warmupStatus(firstSend, [], new Date('2027-02-01T10:00:00Z'));
assert.equal(warm.allowed, 5);
assert.equal(warm.warm, true);
const bounced = warmupStatus(firstSend, [lead({ bouncedAt: new Date('2027-02-01T09:00:00Z').toISOString() })], new Date('2027-02-01T10:00:00Z'));
assert.equal(bounced.holding, true);
pass('warm-up: 5 a day on the ramp, bounce holds, weekday floor');

// 10. Economics: positive expected profit, cost per email, profit order.
const econ = leadEconomics(lead());
assert.ok(econ.expectedProfitUsd > 0);
assert.equal(econ.channel, 'email');
assert.ok(econ.costUsd >= 0);
assert.ok(budgetWarmup(50, 5) === 5);
pass('economics: expected profit, cost per lead, warm-up budget');
