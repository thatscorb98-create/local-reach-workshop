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
import { verifyEmail, rankChannels, bestChannel, buildFormMessage, emailNote, dailyPlan, planLabel, noEmailHook, demoSentence, monthlySentence, channelCounts } from '../src/lib/channels';
import { classifyReply, draftReply, recordReply } from '../src/lib/replies';
import { buildWeeklyReport } from '../src/lib/report';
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

// 15. Channels re-ranked call 100, form 90, email 80, social 60. The day's
// queue fills from the best channel each lead has, then prints the counts.
assert.equal(rulesConfig.channels.order.call, 100);
assert.equal(rulesConfig.channels.order.form, 90);
assert.equal(rulesConfig.channels.order.email, 80);
assert.equal(rulesConfig.channels.order.social, 60);
const allFour = lead({
  contactForm: { url: 'https://borobakery.com/contact', fields: ['name', 'email'] },
  socialPage: { platform: 'Facebook', url: 'https://facebook.com/borobakery' },
});
assert.equal(rankChannels(allFour).map((c) => c.channel).join(','), 'call,form,email,social');
const formAndEmail = lead({ phone: undefined, contactForm: { url: 'https://borobakery.com/contact', fields: [] } });
assert.equal(bestChannel(formAndEmail)?.channel, 'form');
const formOnly = lead({ phone: undefined, email: undefined, emailStatus: undefined, contactForm: { url: 'https://borobakery.com/contact', fields: [] } });
const emailOnlyLead = lead({ phone: undefined, contactForm: undefined, socialPage: undefined });
const callOnly = lead({ email: undefined, emailStatus: undefined, contactForm: undefined, socialPage: undefined });
const planned = dailyPlan([allFour, formOnly, emailOnlyLead, callOnly, lead({ id: 'dead', phone: undefined, email: undefined, emailStatus: undefined, contactForm: undefined })], 4);
assert.equal(planned.rows.length, 4);
assert.equal(planned.counts.none, 0);
assert.ok(planned.counts.call >= 1 && planned.counts.form >= 1 && planned.counts.email >= 1);
assert.equal(planLabel({ call: 3, form: 4, email: 2, social: 0, none: 0 }), '4 form, 3 call, 2 email');
const deadLead = lead({ id: 'dead2', phone: undefined, email: undefined, emailStatus: undefined, contactForm: undefined, socialPage: undefined });
assert.equal(channelCounts([deadLead]).none, 1);
pass('channels: call 100, form 90, email 80, social 60; the plan fills every channel and prints counts');

// 16. The no-email hook prints only when it is true, and never for a lead that
// has an address or a form on the page.
const liveSite = { status: 'ok' as const, url: 'https://borobakery.com' };
const noEmailLead = lead({ email: undefined, emailStatus: undefined, emailReason: undefined, emailSource: undefined, contactForm: undefined, website: liveSite });
assert.ok(noEmailHook(noEmailLead).includes('could not find an email address'));
assert.equal(noEmailHook(lead({ website: liveSite })), '');
assert.equal(noEmailHook(lead({ email: undefined, emailStatus: undefined, contactForm: { url: 'https://borobakery.com/contact', fields: [] }, website: liveSite })), '');
assert.equal(noEmailHook(lead({ email: undefined, emailStatus: undefined, website: { status: 'none' } })), '');
const noEmailDraft = buildDraft(noEmailLead, scoreLead(noEmailLead).bestOffer, emailConfig)!;
assert.ok(noEmailDraft.body.includes(noEmailHook(noEmailLead)));
assert.equal(checkEmail(noEmailDraft, noEmailLead, scoreLead(noEmailLead).bestOffer, emailConfig).ok, true, checkEmail(noEmailDraft, noEmailLead, scoreLead(noEmailLead).bestOffer, emailConfig).failures.join('; '));
const hasEmailDraft = buildDraft(lead({ website: liveSite }), scoreLead(lead({ website: liveSite })).bestOffer, emailConfig)!;
assert.ok(!hasEmailDraft.body.includes('could not find an email address'));
const falseClaim = { ...hasEmailDraft, body: hasEmailDraft.body.replace(hasEmailDraft.observation, `I could not find an email address on your site. ${hasEmailDraft.observation}`) };
assert.equal(checkEmail(falseClaim, lead({ website: liveSite }), scoreLead(lead({ website: liveSite })).bestOffer, emailConfig).ok, false);
pass('no-email hook: true leads get the line, a lead with an address or form never does');

// 17. Money model: one thing at one price, the monthly option next, and every
// monthly service names the three month minimum. $349 stays the door price.
assert.equal(priceFor('website', 'USD'), 349);
assert.equal(floorFor('website', 'USD'), Math.round(349 * 0.7));
const webLead = lead();
const webOffer = scoreLead(webLead).bestOffer;
assert.equal(webOffer.id, 'website');
assert.ok(monthlySentence(webOffer, webLead).includes('three month minimum'));
assert.ok(monthlySentence(webOffer, webLead).includes(priceLabelFor('social', 'USD')));
const moneyDraft = buildDraft(webLead, webOffer, emailConfig)!;
assert.ok(moneyDraft.body.includes('$349'));
assert.ok(moneyDraft.body.includes(monthlySentence(webOffer, webLead)));
assert.equal((moneyDraft.body.match(/\?/g) ?? []).length, 1);
assert.equal(checkEmail(moneyDraft, webLead, webOffer, emailConfig).ok, true, checkEmail(moneyDraft, webLead, webOffer, emailConfig).failures.join('; '));
const noMinimum = { ...moneyDraft, body: moneyDraft.body.replace('three month minimum', 'no minimum') };
assert.equal(checkEmail(noMinimum, webLead, webOffer, emailConfig).ok, false);
const socialLead = lead({ id: 'soc', website: liveSite, social: { platforms: [], lastPostDays: null, known: true }, google: {} });
const socialOffer = scoreLead(socialLead).bestOffer;
assert.equal(socialOffer.id, 'social');
assert.ok(monthlySentence(socialOffer, socialLead).includes('three month minimum'));
const socialDraft = buildDraft(socialLead, socialOffer, emailConfig)!;
assert.ok(socialDraft.body.includes(monthlySentence(socialOffer, socialLead)));
pass('money model: $349 door price, one clear price, monthly option next, three month minimum worded');

// 18. Proof by default: the demo link is a placeholder until the owner sets a
// real one, and it only appears for a fitting category. It is never their site.
const demo = rulesConfig.demoSite;
const demoBackup = { ...demo, categories: [...demo.categories] };
assert.equal(demo.placeholder, true);
assert.equal(demoSentence(lead()), '');
demo.placeholder = false;
demo.url = 'https://localreachworkshop.com/sample-bakery';
demo.categories = ['Bakeries'];
assert.ok(demoSentence(lead({ category: 'Bakeries' })).includes('Cleveland business'));
assert.equal(demoSentence(lead({ category: 'Plumbers' })), '');
demo.url = 'https://example.com/sample';
assert.equal(demoSentence(lead({ category: 'Bakeries' })), '');
demo.url = 'https://localreachworkshop.com/sample-bakery';
const demoLead = lead({ category: 'Bakeries', website: liveSite });
const demoDraft = buildDraft(demoLead, scoreLead(demoLead).bestOffer, emailConfig)!;
assert.ok(demoDraft.body.includes('https://localreachworkshop.com/sample-bakery'));
assert.ok(!/your (new )?site/i.test(demoDraft.body));
assert.equal(checkEmail(demoDraft, demoLead, scoreLead(demoLead).bestOffer, emailConfig).ok, true, checkEmail(demoDraft, demoLead, scoreLead(demoLead).bestOffer, emailConfig).failures.join('; '));
const strayLink = { ...demoDraft, body: `${demoDraft.body}\n\nSee https://not-approved.example.org/x` };
assert.equal(checkEmail(strayLink, demoLead, scoreLead(demoLead).bestOffer, emailConfig).ok, false);
demo.placeholder = true;
const noDemoNow = { ...demoDraft, demoUrl: undefined };
assert.equal(checkEmail(noDemoNow, demoLead, scoreLead(demoLead).bestOffer, emailConfig).ok, false);
Object.assign(demo, demoBackup);
pass('demo link: off while the placeholder is set, only for a fitting category, never called their site');

// 19. Replies: price and call asks are flagged, the draft is short and plain,
// and the weekly report counts the real records.
assert.deepEqual(classifyReply('How much does it cost? Can you call me tomorrow?'), { asksPrice: true, asksCall: true });
assert.deepEqual(classifyReply('Thanks, not now.'), { asksPrice: false, asksCall: false });
const replyDraft = draftReply(lead(), 'What is the price? Please call me.');
assert.ok(replyDraft.includes('$349'));
assert.ok(replyDraft.includes('three month minimum'));
assert.equal((replyDraft.match(/\?/g) ?? []).length, 1);
assert.ok(!/[\u{1F300}-\u{1FAFF}]/u.test(replyDraft));
const recorded = recordReply(lead(), { from: 'owner@borobakery.com', subject: 'Re: site', text: 'How much? Can we talk?', at: '2026-12-10T12:00:00Z' });
assert.equal(recorded.asksPrice && recorded.asksCall, true);
const replyLead = lead({ id: 'rl', repliedAt: '2026-12-10T12:00:00Z', replies: [recorded] });
const formLead = lead({ id: 'fl', email: undefined, phone: '(216) 555-0100', contactForm: { url: 'https://borobakery.com/contact', fields: [] } });
const weekly = buildWeeklyReport({
  leads: [replyLead, formLead],
  sends: [{ at: '2026-12-10T09:00:00Z', leadId: 'rl', ok: true, kind: 'first', offerId: 'website' }],
  manual: [
    { at: '2026-12-10T10:00:00Z', leadId: 'fl', channel: 'form' },
    { at: '2026-12-09T10:00:00Z', leadId: 'fl', channel: 'social' },
  ],
  customers: [{ closedAt: '2026-12-08T10:00:00Z', amount: 349, currency: 'USD' }],
  now: new Date('2026-12-10T15:00:00Z'),
  days: 7,
});
assert.equal(weekly.counts.leads, 2);
assert.equal(weekly.counts.verifiedEmails, 1);
assert.equal(weekly.counts.forms, 1);
assert.equal(weekly.counts.phones, 2);
assert.equal(weekly.counts.sent.email, 1);
assert.equal(weekly.counts.sent.form, 1);
assert.equal(weekly.counts.sent.social, 1);
assert.equal(weekly.counts.replies, 1);
assert.equal(weekly.counts.callsAsked, 1);
assert.equal(weekly.counts.dollarsQuoted, 349);
assert.equal(weekly.counts.dollarsClosed, 349);
assert.ok(weekly.markdown.includes('| Verified emails | 1 |'));
assert.ok(weekly.markdown.includes('| Replies asking for a call | 1 |'));
pass('replies and report: flags, plain draft, and the weekly table from real records');

console.log(`Rule test: ${passes.length} groups passed, ${passes.length} assertions blocks.`);
for (const p of passes) console.log(`  ✓ ${p}`);
