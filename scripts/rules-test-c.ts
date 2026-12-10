import assert from 'node:assert/strict';
import { configIssues, floorFor, priceFor, priceLabelFor, rulesConfig, limitsConfig, assertConfig, leadsConfig, ConfigConflictError } from '../src/lib/rules';
import { dayPlan } from '../src/lib/markets';
import { observationDetail, holdReason } from '../src/lib/observation';
import { parseDdg, parseDdgLite, parseBing } from './lib/search';
import { assessCandidate, cleanName, duplicateReason, isNewsTitle, newsBusinessName, isGenericTitle } from './lib/leadQuality';
import { emailEligibility, emailQueue, emailRows, planFor, sendsFor, followUpAfterDays } from '../src/lib/batches';
import { buildDraft, checkEmail } from '../src/lib/emails';
import { emailConfig, scoreLead, offerDef } from '../src/lib/scoring';
import { isUsLead, isUsMarket } from '../src/lib/geo';
import { verifyEmail, rankChannels, bestChannel, buildFormMessage, emailNote, dailyPlan, planLabel, noEmailHook, demoSentence, monthlySentence, channelCounts } from '../src/lib/channels';
import { classifyReply, draftReply, recordReply } from '../src/lib/replies';
import { buildWeeklyReport } from '../src/lib/report';
import { budgetWarmup, warmupStatus } from '../src/lib/warmup';
import { leadEconomics } from '../src/lib/economics';
import { buildSheet, sheetQueue, sheetShortMessage } from '../src/lib/callsheet';
import { learn, summarizeBuckets } from '../src/lib/experiments';
import type { Lead, Enrichment } from '../../src/lib/types';
import { day, lead, now, pass } from './lib/testKit';

// 20. Search providers: links and titles parse from a DuckDuckGo page, its lite
// page and a Bing page, and the wrapped links are unwrapped to the real site.
const ddgPage = `<div class="result results_links"><h2><a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fborobakery.com%2F&amp;rut=abc">Boro Bakery | Cleveland</a></h2><a class="result__snippet" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fborobakery.com%2F">Family bakery on Lorain Ave.</a></div>`;
const ddg = parseDdg(ddgPage);
assert.equal(ddg.length, 1);
assert.equal(ddg[0].url, 'https://borobakery.com/');
assert.equal(ddg[0].title, 'Boro Bakery | Cleveland');
assert.ok(ddg[0].content.includes('Family bakery'));
const litePage = `<a rel="nofollow" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fborobakery.com%2F" class='result-link'>Boro Bakery</a><td class='result-snippet'>Family bakery.</td>`;
const lite = parseDdgLite(litePage);
assert.equal(lite.length, 1);
assert.equal(lite[0].url, 'https://borobakery.com/');
const bingPage = `<ol id="b_results"><li class="b_algo"><h2><a href="https://www.bing.com/ck/a?!&amp;&amp;u=a1aHR0cHM6Ly9ib3JvYmFrZXJ5LmNvbS8&amp;ntb=1">Boro Bakery</a></h2><div class="b_caption"><p class="b_lineclamp2">Family bakery in Cleveland.</p></div></li></ol>`;
const bing = parseBing(bingPage);
assert.equal(bing.length, 1);
assert.equal(bing[0].url, 'https://borobakery.com/');
assert.equal(bing[0].title, 'Boro Bakery');
assert.ok(bing[0].content.includes('Cleveland'));
assert.equal(parseDdg('<html><body>anomaly</body></html>').length, 0);
assert.equal(rulesConfig.search.order[0], 'ddg');
assert.ok(rulesConfig.search.order.includes('tavily'));
assert.ok(rulesConfig.search.delayMinMs >= 1500 && rulesConfig.search.delayMaxMs <= 2000);
assert.equal(rulesConfig.search.resultsPerPage, 20);
pass('search providers: ddg html, ddg lite and bing parse real markup; ddg first, 1.5-2 s gap, 20 a page');

// 21. Observation chain: built only from stored facts, in the set order, with
// the year and the status named. A clean lead is held, and the hold lists the
// checks that found nothing.
const iso = now.toISOString();
const enr = (patch: Partial<Enrichment> = {}): Enrichment => ({
  fetchedAt: iso,
  pages: [],
  noEmailFound: false,
  noPhoneFound: false,
  https: true,
  mobileViewport: true,
  contactForm: true,
  oldCopyright: false,
  copyrightYear: 2026,
  emailsFound: [],
  phonesFound: [],
  ...patch,
});
const obsLead = (patch: Partial<Lead> = {}): Lead =>
  lead({ id: 'obs', website: { status: 'ok', url: 'https://borobakery.com' }, google: { reviews: 12, rating: 4.6, unansweredReviews: 0 }, ...patch });
assert.equal(observationDetail(lead({ website: { status: 'none' }, enrichment: undefined }))?.id, 'no-website');
const noEmailObs = obsLead({ email: undefined, emailStatus: undefined, emailReason: undefined, emailSource: undefined, contactForm: undefined, enrichment: enr({ https: false }) });
assert.equal(observationDetail(noEmailObs)?.id, 'no-email');
assert.equal(observationDetail(obsLead({ enrichment: enr({ https: false }) }))?.id, 'not-https');
const oldCopy = observationDetail(obsLead({ enrichment: enr({ oldCopyright: true, copyrightYear: 2017, mobileViewport: false }) }));
assert.equal(oldCopy?.id, 'old-copyright');
assert.ok(oldCopy?.text.includes('2017'));
assert.equal(observationDetail(obsLead({ enrichment: enr({ mobileViewport: false }) }))?.id, 'no-mobile');
assert.equal(observationDetail(obsLead({ enrichment: enr({ contactForm: false }) }))?.id, 'no-form');
const failed = observationDetail(obsLead({ enrichment: enr({ pages: [{ url: 'https://borobakery.com/contact', status: 404, ok: false, fetchedAt: iso, kind: 'contact' }] }) }));
assert.equal(failed?.id, 'page-failed');
assert.ok(failed?.text.includes('404'));
assert.equal(observationDetail(obsLead({ google: { reviews: 12, rating: 4.6, unansweredReviews: 8 }, enrichment: enr() }))?.id, 'unanswered-reviews');
// Nothing invented: a clean lead has no observation and is held with the checks named.
const cleanLead = obsLead({ id: 'clean', phone: undefined, contactForm: undefined, enrichment: enr(), pages: [{ url: 'https://borobakery.com/', status: 200, ok: true, fetchedAt: iso, kind: 'site' }] });
assert.equal(observationDetail(cleanLead), null);
assert.equal(holdReason(cleanLead).includes('Checked:'), true);
assert.ok(holdReason(cleanLead).includes('the mobile viewport'));
const cleanRows = emailRows([cleanLead], [], '2026-12-10', {});
assert.equal(cleanRows.length, 1);
assert.equal(cleanRows[0].draft, null);
assert.ok(cleanRows[0].check.failures[0].includes('Checked:'));
// An observation draft now exists for a lead whose only facts are stored page facts.
const httpsDraft = buildDraft(obsLead({ enrichment: enr({ https: false }) }), scoreLead(obsLead()).bestOffer, emailConfig)!;
assert.ok(httpsDraft.body.includes('http, not https'));
assert.equal(checkEmail(httpsDraft, obsLead({ enrichment: enr({ https: false }) }), scoreLead(obsLead()).bestOffer, emailConfig).ok, true);
pass('observation chain: no site, no email, https, copyright year, viewport, form, page status, reviews; a clean lead is held with the checks named');

// 22. The plan and the email queue are one thing. Calls stop at the fixed 20,
// the rest spill to their next channel, and the plan's email count equals what
// the batch will queue. A lead that may not be emailed is in neither.
const emailReady = Array.from({ length: 26 }, (_, i) =>
  lead({
    id: `plan-${i}`,
    business: `Plan Lead ${i}`,
    email: `owner${i}@planlead${i}.com`,
    emailSource: `https://planlead${i}.com/contact`,
    phone: `(216) 555-${String(1000 + i)}`,
    website: { status: 'none' },
  }),
);
const planAll = planFor(emailReady);
const queueAll = emailQueue(emailReady, [], '2026-12-10', now);
assert.ok(planAll.counts.call <= rulesConfig.callSheet.size);
assert.ok(queueAll.length >= 3);
// The daily cap is 5, so the plan can name more email rows than one day sends.
assert.equal(queueAll.length, Math.min(planAll.counts.email, emailConfig.daily.emailCap));
// The call channel itself stops at the fixed sheet size.
const callers = Array.from({ length: 25 }, (_, i) => lead({ id: `call-${i}`, business: `Call Lead ${i}`, phone: `(216) 555-${String(3000 + i)}`, email: undefined, emailStatus: undefined }));
assert.equal(dailyPlan(callers).counts.call, rulesConfig.callSheet.size);
assert.equal(dailyPlan(callers).rows.length, rulesConfig.callSheet.size);
assert.deepEqual(
  queueAll.map((q) => q.lead.id),
  planAll.rows
    .filter((r) => r.option.channel === 'email')
    .map((r) => r.lead.id)
    .slice(0, emailConfig.daily.emailCap),
);
assert.equal(planAll.label, planLabel(planAll.counts));
// A follow-up that is due is an email row in the plan, not a lost call slot.
const dueFollow = lead({
  id: 'due-follow',
  phone: undefined,
  status: 'contacted',
  contactedAt: new Date(now.getTime() - 5 * day).toISOString(),
  website: { status: 'none' },
});
assert.equal(planFor([dueFollow]).counts.email, 1);
assert.equal(emailQueue([dueFollow], [], '2026-12-10', now)[0].kind, 'follow-up');
// An unverified address is in neither the plan nor the queue, so the two agree.
const unverifiedPlan = lead({ id: 'unverified-plan', emailStatus: 'unverified', website: { status: 'none' } });
assert.equal(planFor([unverifiedPlan]).counts.email, 0);
assert.equal(emailQueue([unverifiedPlan], [], '2026-12-10', now).length, 0);
// Already sent today drops out of the queue, and the plan count is the only
// other number the batch prints.
assert.equal(emailQueue(emailReady, [{ leadId: 'plan-20', date: '2026-12-10' }], '2026-12-10', now).length, planAll.counts.email - 1);
pass('plan and queue agree: calls stop at 20 and spill, email count equals the queue, due follow-ups are email rows, unverified is in neither');

// 23. One market, one currency. Every offer and every template writes its price
// once, in USD with a dollar sign, and the strict check fails a draft that names
// any other currency.
const moneyLead = lead({ id: 'money', website: { status: 'none' } });
for (const id of ['website', 'reviews', 'social', 'design'] as const) {
  const base = scoreLead(moneyLead).bestOffer;
  const decision = {
    ...base,
    id,
    price: priceFor(id, 'USD'),
    priceLabel: priceLabelFor(id, 'USD'),
    priceNote: offerDef(id).priceNote,
    floor: floorFor(id, 'USD'),
    currency: 'USD' as const,
  };
  for (let variant = 0; variant < 2; variant++) {
    const draft = buildDraft(moneyLead, decision, emailConfig, variant);
    assert.ok(draft, `${id} draft should exist`);
    assert.ok(draft!.body.includes('$'), `${id} draft must show a dollar price`);
    assert.equal(/A\$|CA\$|NZ\$|€|£/.test(draft!.body), false, `${id} draft names a foreign currency symbol`);
    assert.equal(/\b(AUD|CAD|EUR|GBP|NZD)\b/.test(draft!.body), false, `${id} draft names a foreign currency code`);
    assert.equal(draft!.offer.currency, 'USD');
    assert.equal(checkEmail(draft!, moneyLead, decision, emailConfig).ok, true, checkEmail(draft!, moneyLead, decision, emailConfig).failures.join('; '));
  }
}
// A stale lead from an old market still gets USD copy, and the guard catches a
// hand-edited euro price.
const staleLead = lead({ id: 'stale', country: 'Ireland', countryCode: 'IE', currency: 'EUR' });
assert.equal(scoreLead(staleLead).bestOffer.currency, 'USD');
const staleDraft = buildDraft(staleLead, scoreLead(staleLead).bestOffer, emailConfig)!;
assert.equal(/€|£|A\$/.test(staleDraft.body), false);
const usdDraft = buildDraft(lead(), scoreLead(lead()).bestOffer, emailConfig)!;
const euroDraft = { ...usdDraft, body: usdDraft.body.replaceAll(usdDraft.offer.priceLabel, '€329') };
const euroCheck = checkEmail(euroDraft, lead(), scoreLead(lead()).bestOffer, emailConfig);
assert.equal(euroCheck.ok, false);
assert.ok(euroCheck.failures.some((f) => f.includes('other than USD')));
pass('USD only: every offer and template writes one dollar price, and the strict check fails any other currency');

// 24. The desk sells in the United States only. No market, plan or lead may sit
// outside the US, and the Ohio cities around Cleveland are searched.
assert.deepEqual(leadsConfig.markets.map((m) => m.code), ['US']);
assert.equal(leadsConfig.markets.every((m) => m.country === 'United States' && m.currency === 'USD'), true);
assert.deepEqual(rulesConfig.markets.englishFirst, ['US']);
const ohio = leadsConfig.markets[0].regions.find((r) => r.id === 'ohio')!;
for (const city of ['Cleveland', 'Euclid', 'Lakewood', 'Parma', 'Garfield Heights', 'Maple Heights', 'Cleveland Heights', 'Shaker Heights', 'Warrensville Heights', 'Bedford', 'Brook Park', 'Middleburg Heights']) {
  assert.ok(ohio.cities.includes(city), `${city} must be an Ohio search city`);
}
const priorities = leadsConfig.markets[0].regions.map((r) => (r as { priority?: number }).priority ?? 3);
assert.deepEqual(priorities, [...priorities].sort((a, b) => a - b));
assert.equal(priorities[0], 1);
const plans = dayPlan(now);
assert.ok(plans.length >= 20);
assert.ok(plans.length <= leadsConfig.maxQueriesPerRun);
assert.equal(plans.every((p) => isUsMarket(p.marketCode) && p.country === 'United States' && p.currency === 'USD'), true);
const planCities = new Set(plans.map((p) => p.city));
assert.ok(planCities.size >= 5 && planCities.size <= 6);
assert.equal(plans.length, planCities.size * 8);
assert.equal(plans.some((p) => !p.query.includes('near me') && p.query.includes(', OH')), true);
for (const code of ['GB', 'IE', 'AU', 'CA', 'NZ']) {
  assert.equal(isUsMarket(code), false);
  assert.equal(isUsLead({ countryCode: code }), false);
}
assert.equal(isUsMarket(undefined), false);
assert.equal(isUsLead({ countryCode: 'US' }), true);
assert.equal(isUsLead({ country: 'United States' }), true);
assert.equal(isUsLead({ country: 'Ireland' }), false);
assert.equal(isUsLead({}), false);
pass('US only: one market, USD everywhere, Ohio first with the Cleveland suburbs, and no plan or lead outside the US');
