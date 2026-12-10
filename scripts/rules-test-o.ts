// 38. The phone dashboard: every call outcome, deal stage and reply rule comes
// from config/dashboard.json, money is counted in cents, the lrw_ tables are
// the only ones the page uses, and the prices are untouched.
import assert from 'node:assert/strict';
import { lead, pass } from './lib/testKit';
import { draftAnswer, draftIssues, wordCount } from '../src/lib/dash/replyDraft';
import { callOutcome, dashConfig, dealStage, money, offerById } from '../src/lib/dash/config';
import { callReady, centsToDollars, dashLeadFromLead, dollarsToCents, moneyTotals } from '../src/lib/dash/model';
import { TABLES, type CallRecord, type DealRecord } from '../src/lib/dash/db';

const website = offerById('website');
assert.ok(website, 'the website offer is in config/offers.json');

// The prices the owner set never move because of this page.
assert.equal(offerById('website')?.price, 349);
assert.equal(offerById('reviews')?.price, 99);
assert.equal(offerById('social')?.price, 199);
assert.equal(offerById('design')?.price, 149);

// The page reads and writes only the lrw_ tables.
assert.deepEqual(TABLES, { leads: 'lrw_leads', calls: 'lrw_calls', deals: 'lrw_deals', replies: 'lrw_replies', emails: 'lrw_emails' });

// The five call outcomes, the deal stage each one opens, and the lead status.
assert.deepEqual(
  dashConfig.callOutcomes.map((o) => o.id),
  ['no_answer', 'call_back', 'not_interested', 'quote', 'sold'],
);
assert.equal(callOutcome('quote')?.dealStage, 'quoted');
assert.equal(callOutcome('sold')?.dealStage, 'won');
assert.equal(callOutcome('sold')?.leadStatus, 'contacted');
assert.equal(callOutcome('not_interested')?.leadStatus, 'not_interested');
assert.equal(callOutcome('no_answer')?.dealStage, null);
assert.equal(dealStage('lost')?.kind, 'lost');

// A reply draft that asks for a price and one that does not.
const priceAsk = draftAnswer({
  business: 'Boro Bakery',
  text: 'How much is a website?',
  offer: website!,
  priceLabel: website!.priceLabel,
  asksPrice: true,
  asksCall: false,
});
const plain = draftAnswer({
  business: 'Boro Bakery',
  text: 'Sounds good',
  offer: website!,
  priceLabel: website!.priceLabel,
  asksPrice: false,
  asksCall: false,
});

for (const draft of [priceAsk, plain]) {
  assert.deepEqual(draftIssues(draft), [], draft);
  assert.ok(wordCount(draft) < dashConfig.reply.maxWords);
  assert.ok(draft.trimEnd().endsWith(dashConfig.reply.optOut));
  assert.ok(draft.includes('Corbin Sullivan, Local Reach Workshop'));
  assert.ok(draft.includes('thatscorb98@gmail.com'));
  assert.ok(draft.includes('1223 Argonne Rd, South Euclid, OH 44121'));
  assert.ok(!/[!]/.test(draft));
  assert.ok(!/[—–]/.test(draft));
  assert.ok(!/\bai\b/i.test(draft));
}

// The rules catch a draft that breaks them.
assert.ok(draftIssues(plain.replace('Hi,', 'Hi —')).includes('dash used as punctuation'));
assert.ok(draftIssues(`${plain}\n\nI am an AI.`).length > 0);
assert.ok(draftIssues(`${plain}\n\n- one\n- two`).includes('list'));
assert.ok(draftIssues(plain.replace('Hi,', 'Hi!')).includes('exclamation mark'));
assert.ok(draftIssues(plain.replace(dashConfig.reply.optOut, '')).includes('missing opt-out line'));

// Dollars go into the database as cents, and come back out as dollars.
assert.equal(dollarsToCents('349'), 34900);
assert.equal(dollarsToCents('$1,299.50'), 129950);
assert.equal(dollarsToCents('0'), null);
assert.equal(centsToDollars(34900), 349);
assert.equal(money(1299), '$1,299');

// Money totals count quoted, won and lost separately.
const deals: DealRecord[] = [
  { id: 'd1', lead_id: null, business: 'A', amount_cents: 34900, stage: 'quoted', note: null, at: '2026-12-10T10:00:00Z' },
  { id: 'd2', lead_id: null, business: 'B', amount_cents: 19900, stage: 'won', note: null, at: '2026-12-10T11:00:00Z' },
  { id: 'd3', lead_id: null, business: 'C', amount_cents: 9900, stage: 'lost', note: null, at: '2026-12-10T12:00:00Z' },
];
assert.deepEqual(moneyTotals(deals), { quoted: 34900, won: 19900, lost: 9900 });

// A lead with no phone is never ready to call. A lead sold on a call drops out.
const noPhone = dashLeadFromLead(lead({ id: 'no-phone', business: 'No Phone Cafe', phone: '', neighborhood: 'Cleveland, OH' }));
const withPhone = dashLeadFromLead(lead({ id: 'with-phone', business: 'Boro Bakery', phone: '(216) 555-0101', neighborhood: 'Cleveland, OH' }));
assert.equal(callReady([noPhone], [], []).length, 0, 'no phone, no call');
const sold: CallRecord = {
  id: 'c1',
  lead_id: withPhone.id,
  business: withPhone.business,
  outcome: 'sold',
  at: '2026-12-10T12:00:00Z',
  note: null,
};
assert.equal(callReady([withPhone], [sold], []).filter((r) => r.id === withPhone.id).length, 0, 'a sold lead leaves the queue');
assert.ok(callReady([withPhone], [], []).length <= dashConfig.calls.perDay, 'the phone list stops at the daily size');

pass('phone dashboard: lrw_ tables, cents, outcomes, stages, prices and reply drafts follow config');
