// 40. Automatic lead top-up: the callable pool, the 20 and 80 numbers from
// config/rules.json, and the stop at the target or the time limit.
import assert from 'node:assert/strict';
import { lead, pass } from './lib/testKit';
import { configIssues, rulesConfig, topupIssues } from '../src/lib/rules';
import { callFloor } from '../src/lib/callsheet';
import { scoreLead } from '../src/lib/scoring';
import { callablePool, topUpLeads, todayKey } from '../src/lib/topup';
import type { Lead } from '../src/lib/types';

const date = todayKey(new Date('2026-12-10T15:00:00Z'));

// A lead that scores above the call sheet floor and has a phone.
const strong = (i: number): Lead => lead({ id: `pool-${i}`, business: `Voss ${i} Studio`, status: 'new' });
assert.ok(scoreLead(strong(0)).score >= callFloor, 'the fixture lead reaches the call sheet floor');

// A complete, current business scores below the floor, so it is not callable.
const complete = lead({
  id: 'complete',
  business: 'Complete Cafe',
  status: 'new',
  website: { status: 'ok', url: 'https://completecafe.com' },
  google: { reviews: 300, rating: 4.8, photos: 20, verified: true, unansweredReviews: 0, categoryMedianReviews: 40 },
  social: { platforms: ['Facebook'], lastPostDays: 3, known: true },
  branding: { logo: true, photos: 20 },
});
assert.ok(scoreLead(complete).score < callFloor);

// The pool: a phone, status new, the score floor, a clean junk gate, and not
// already on today's 20 lead sheet.
const mixed: Lead[] = [
  ...Array.from({ length: 21 }, (_, i) => strong(i)),
  lead({ id: 'no-phone', business: 'No Phone Cafe', phone: undefined, status: 'new' }),
  lead({ id: 'contacted', business: 'Contacted Cafe', status: 'contacted' }),
  lead({ id: 'junk', business: 'Home Bakeries in Cleveland', status: 'new' }),
  complete,
];
const mixedPool = callablePool(mixed, date);
assert.equal(mixedPool.length, 1, 'one strong lead is left after the 20 call sheet places');
assert.equal(mixedPool[0].id, 'pool-20');
assert.ok(callablePool(mixed, date, 100).length === 0, 'the floor comes from the call sheet');

// A pool above 20 does nothing, prints one line and adds no lead.
let findCalls = 0;
const above: Lead[] = Array.from({ length: 45 }, (_, i) => strong(i));
const skipped = await topUpLeads(
  {
    loadLeads: async () => above,
    find: async () => {
      findCalls += 1;
      return { added: 0, leads: above };
    },
    cities: ['Cleveland', 'Parma'],
    date,
  },
  rulesConfig.topup,
);
assert.equal(skipped.skipped, true);
assert.equal(skipped.added, 0);
assert.equal(skipped.startPool, 25);
assert.equal(findCalls, 0, 'the finder never runs while the pool is above the floor');

// A pool at the floor exactly is topped up: 20 callable leads plus 80 is 100.
let added = 0;
const atFloor: Lead[] = Array.from({ length: 40 }, (_, i) => strong(i));
const grown = await topUpLeads(
  {
    loadLeads: async () => atFloor,
    find: async (cities) => {
      assert.ok(cities.length > 0 && cities.length <= 2, 'a chunk is one or two cities');
      for (const city of cities) {
        added += 1;
        atFloor.push(strong(1000 + added));
      }
      return { added: cities.length, leads: atFloor };
    },
    cities: ['Cleveland', 'Parma', 'Euclid'],
    date,
  },
  { ...rulesConfig.topup, belowPool: 20, addLeads: 80, maxMinutes: 4 },
);
assert.equal(grown.skipped, false);
assert.equal(grown.startPool, 20);
assert.equal(grown.added, 80, 'the top-up adds exactly the 80 the rule asks for');
assert.equal(grown.endPool, 100);
assert.equal(grown.stop, 'target reached');

// The time limit stops the run even when the target is not reached.
let clock = 0;
const paced: Lead[] = Array.from({ length: 30 }, (_, i) => strong(i));
const timed = await topUpLeads(
  {
    loadLeads: async () => paced,
    find: async () => {
      clock += 30_000;
      paced.push(strong(5000 + clock));
      return { added: 1, leads: paced };
    },
    cities: ['Cleveland', 'Parma'],
    date,
    now: () => clock,
  },
  { belowPool: 20, addLeads: 80, maxMinutes: 1 },
);
assert.equal(timed.stop, 'time is up');
assert.ok(timed.added > 0 && timed.added < 80, 'it adds some leads, then the clock stops it');

// The numbers are config, not code: with no config argument the run uses
// rulesConfig.topup, so a pool of 25 is above the file's floor of 20 and stops.
const fromFile = await topUpLeads({
  loadLeads: async () => above,
  find: async () => ({ added: 0, leads: above }),
  cities: ['Cleveland'],
  date,
});
assert.equal(fromFile.skipped, true);
assert.equal(fromFile.startPool, 25);
assert.equal(fromFile.stop, 'pool is above the floor');

// A bad value fails validation, a good one passes.
assert.equal(configIssues().length, 0);
assert.equal(topupIssues(rulesConfig.topup).length, 0);
for (const bad of [
  { ...rulesConfig.topup, belowPool: 0 },
  { ...rulesConfig.topup, belowPool: 2.5 },
  { ...rulesConfig.topup, addLeads: 0 },
  { ...rulesConfig.topup, addLeads: -80 },
  { ...rulesConfig.topup, maxMinutes: 0 },
  { ...rulesConfig.topup, maxMinutes: 5 },
]) {
  assert.ok(topupIssues(bad).length > 0, `a bad top-up value fails: ${JSON.stringify(bad)}`);
}

pass('top-up: the pool is real callable leads, the 20 and 80 numbers come from config/rules.json, and a bad value fails validation');
