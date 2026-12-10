import assert from 'node:assert/strict';
import { emailEligibility, emailRows } from '../src/lib/batches';
import { buildDraft, checkEmail } from '../src/lib/emails';
import { FIXTURE_REFUSAL, isFixtureLead } from '../src/lib/fixtures';
import { emailConfig, scoreLead } from '../src/lib/scoring';
import {
  offersForObservation,
  pickVariety,
  recentUses,
  tradeGroupFor,
  varietyCombinations,
  varietyConfig,
  varietyIssues,
  type VarietyUse,
} from '../src/lib/variety';
import type { EmailDraft } from '../src/lib/types';
import { day, lead, now, pass } from './lib/testKit';

// 25. Variety: the config offers real choices, the pick rotates inside a trade
// group, and the strict check fails a shared opening, observation, ask or
// subject within the seven day window.
const cfg = varietyConfig();
assert.equal(Object.keys(cfg.groups).length, 8, 'eight trade groups');
for (const [id, group] of Object.entries(cfg.groups)) {
  assert.ok(group.openings.length >= 3, `${id} needs three openings`);
  assert.ok(group.offers.length >= 3, `${id} needs three offers`);
  for (const offer of group.offers) {
    assert.ok(String(cfg.offers[offer] ?? '').includes('{{price}}'), `${id}/${offer} draws its price from config`);
  }
}
assert.ok(Object.keys(cfg.asks).length >= 3, 'three asks');
assert.ok(cfg.observations.length >= 9, 'nine observations');
const combos = varietyCombinations();
const askCount = Object.keys(cfg.asks).length;
const obsCount = cfg.observations.length;
assert.equal(combos.perGroup.food, cfg.groups.food.openings.length * cfg.groups.food.offers.length * askCount * obsCount);
assert.equal(
  combos.total,
  Object.values(cfg.groups).reduce((n, g) => n + g.openings.length * g.offers.length * askCount * obsCount, 0),
);

// Three food leads with different facts take three different openings,
// observations and asks, and all three pass the strict check.
const foodLead = (id: string, patch: Partial<EmailDraft> & Record<string, unknown> = {}) =>
  lead({ id, business: `Food Place ${id}`, category: 'Cafes', email: `owner@${id}.com`, emailSource: `https://${id}.com/contact`, phone: undefined, ...patch } as never);
const leads3 = [
  foodLead('food-a', {}),
  foodLead('food-b', { website: { status: 'ok', url: 'https://borobakery.com' }, hoursListed: false }),
  foodLead('food-c', {
    website: { status: 'ok', url: 'https://borobakery.com' },
    hoursListed: true,
    google: { reviews: 30, rating: 4.2, photos: 0, verified: true, unansweredReviews: 6, categoryMedianReviews: 40 },
    social: { platforms: [], lastPostDays: null, known: true },
  }),
];
assert.equal(tradeGroupFor(leads3[0]), 'food');
const drafts: EmailDraft[] = [];
const recent: VarietyUse[] = [];
for (const l of leads3) {
  const draft = buildDraft(l, scoreLead(l).bestOffer, emailConfig, 0, 3, recent);
  assert.ok(draft, `draft for ${l.business}`);
  const check = checkEmail(draft!, l, scoreLead(l).bestOffer, emailConfig);
  assert.equal(check.ok, true, `${l.business}: ${check.failures.join('; ')}`);
  const v = draft!.variety!;
  assert.equal(v.group, 'food');
  assert.ok(cfg.groups.food.offers.includes(v.offer));
  assert.ok(draft!.body.includes(draft!.offer.priceLabel));
  drafts.push(draft!);
  recent.push({ ...v, at: now.toISOString(), subject: draft!.subject });
}
const openings = new Set(drafts.map((d) => d.variety!.opening));
const observations = new Set(drafts.map((d) => d.variety!.observation));
const asks = new Set(drafts.map((d) => d.variety!.ask));
const offers = new Set(drafts.map((d) => d.variety!.offer));
assert.equal(openings.size, 3, 'three openings in one group');
assert.equal(observations.size, 3, 'three observations in one group');
assert.equal(asks.size, 3, 'three asks in one group');
// Each offer must answer that draft's observation, so the offer pool follows the
// observation list in config. At least two offers still appear.
assert.ok(offers.size >= 2, 'two or more offers in one group');
for (const draft of drafts) {
  assert.ok(offersForObservation(draft.variety!.observation).includes(draft.variety!.offer), `${draft.variety!.observation} is answered by ${draft.variety!.offer}`);
}
const subjects = new Set(drafts.map((d) => d.subject.toLowerCase()));
assert.equal(subjects.size, 3, 'three subject lines in one group');

const rows = drafts.map((draft, i) => ({ lead: leads3[i], draft }));
const history = leads3.map((l, i) => ({
  ...l,
  lastSentAt: now.toISOString(),
  lastSubject: drafts[i].subject,
  variety: drafts[i].variety,
}));
assert.deepEqual(varietyIssues(rows, now, history), [], 'distinct drafts pass the variety gate');

// A shared opening fails, and so does a shared observation, ask and subject.
const clash = { ...drafts[1], variety: { ...drafts[1].variety!, opening: drafts[0].variety!.opening }, subject: drafts[0].subject };
const clashIssues = varietyIssues([{ lead: leads3[0], draft: drafts[0] }, { lead: leads3[1], draft: clash }], now);
assert.ok(clashIssues.some((i) => i.includes('share an opening')));
assert.ok(clashIssues.some((i) => i.includes('share a subject line')));
const sameObs = { ...drafts[1], variety: { ...drafts[1].variety!, observation: drafts[0].variety!.observation } };
assert.ok(varietyIssues([{ lead: leads3[0], draft: drafts[0] }, { lead: leads3[1], draft: sameObs }], now).some((i) => i.includes('share an observation')));
const sameAsk = { ...drafts[1], variety: { ...drafts[1].variety!, ask: drafts[0].variety!.ask } };
assert.ok(varietyIssues([{ lead: leads3[0], draft: drafts[0] }, { lead: leads3[1], draft: sameAsk }], now).some((i) => i.includes('share an ask')));

// Inside seven days the pick avoids every choice already used in the group.
const fresh = lead({ id: 'food-d', business: 'Food Place d', category: 'Cafes' });
const used = [{ ...drafts[0].variety!, at: new Date(now.getTime() - 2 * day).toISOString() }];
const picked = pickVariety(fresh, used);
assert.ok(picked);
assert.notEqual(picked!.variety.opening, used[0].opening);
if (offersForObservation(picked!.variety.observation).length > 1) {
  assert.notEqual(picked!.variety.offer, used[0].offer);
} else {
  // One answer only: the same offer is the correct one again.
  assert.equal(picked!.variety.offer, offersForObservation(picked!.variety.observation)[0]);
}
assert.notEqual(picked!.variety.ask, used[0].ask);
assert.equal(recentUses([{ ...leads3[0], variety: used[0], lastSentAt: used[0].at }], now).length, 1);
const old = new Date(now.getTime() - 8 * day).toISOString();
assert.equal(recentUses([{ ...leads3[0], variety: used[0], lastSentAt: old }], now).length, 0);

// A subject repeated to the same group inside the window fails.
const repeatLead = { ...lead({ id: 'food-e', business: 'Food Place e', category: 'Cafes' }), lastSubject: drafts[0].subject, lastSentAt: new Date(now.getTime() - day).toISOString() };
const repeatIssue = varietyIssues([{ lead: leads3[0], draft: drafts[0] }], now, [repeatLead]);
assert.ok(repeatIssue.some((i) => i.includes('subject')), 'a repeated subject is caught');

// The batch writes varied drafts too, and a fixture lead never reaches a send.
const fixture = lead({ id: 'fixture-cafe', business: 'Fixture Cafe', source: 'fixture', notes: ['fixture for tests'] });
assert.equal(isFixtureLead(fixture), true);
assert.equal(emailEligibility(fixture, now), FIXTURE_REFUSAL);
assert.equal(emailRows([fixture], [], '2026-12-10', {}).length, 0);
assert.equal(isFixtureLead(lead({ id: 'fixture-pet', business: 'Fixture Pet' })), true);
assert.equal(isFixtureLead(lead({ id: 'real-cafe' })), false);
const batchRows = emailRows(leads3, [], '2026-12-10', {});
assert.equal(batchRows.length, 3);
assert.equal(batchRows.every((r) => r.check.ok), true, batchRows.map((r) => r.check.failures.join('; ')).join(' | '));
assert.equal(new Set(batchRows.map((r) => r.draft!.variety!.opening)).size, 3);
pass('variety: per-group openings, offers, observations and asks rotate; the 7-day gate fails a shared pick or subject; fixtures never send');
