import assert from 'node:assert/strict';
import { demoSentence, demoUrlFor, buildFormMessage } from '../src/lib/channels';
import { buildDraft } from '../src/lib/emails';
import { callScript } from '../src/lib/batches';
import { emailConfig, scoreLead } from '../src/lib/scoring';
import { rulesConfig } from '../src/lib/rules';
import { tradeGroupFor } from '../src/lib/variety';
import type { Lead } from '../src/lib/types';
import { lead, pass } from './lib/testKit';

// 30. One demo per trade group, and never another group's demo. Every group has
// a demo now, so every email, form message and call script carries a link.
const demos = rulesConfig.demoSites.groups;
const groups = ['food', 'personal', 'health', 'pet', 'fitness', 'auto', 'home', 'retail'];

for (const group of groups) {
  assert.ok(/^https:\/\/[^\s]+$/.test(demos[group] ?? ''), `${group} needs a demo URL`);
}
const urls = groups.map((g) => demos[g]);
assert.equal(new Set(urls).size, urls.length, 'each trade group has its own demo');

const cases: { category: string; group: string }[] = [
  { category: 'Restaurants', group: 'food' },
  { category: 'Cafes', group: 'food' },
  { category: 'Bakeries', group: 'food' },
  { category: 'Deli', group: 'food' },
  { category: 'Salons', group: 'personal' },
  { category: 'Barbers', group: 'personal' },
  { category: 'Nail salon', group: 'personal' },
  { category: 'Dentists', group: 'health' },
  { category: 'Chiropractor', group: 'health' },
  { category: 'Pet care', group: 'pet' },
  { category: 'Pet grooming', group: 'pet' },
  { category: 'Gyms', group: 'fitness' },
  { category: 'Fitness studio', group: 'fitness' },
  { category: 'Martial arts', group: 'fitness' },
  { category: 'Boxing gym', group: 'fitness' },
  { category: 'Auto repair', group: 'auto' },
  { category: 'Tyre shop', group: 'auto' },
  { category: 'Plumbers', group: 'home' },
  { category: 'HVAC', group: 'home' },
  { category: 'Roofing', group: 'home' },
  { category: 'Hardware store', group: 'retail' },
  { category: 'Florists', group: 'retail' },
];

for (const c of cases) {
  assert.equal(tradeGroupFor(lead({ category: c.category })), c.group, `${c.category} is in ${c.group}`);
  assert.equal(demoUrlFor(lead({ category: c.category })), demos[c.group], `${c.category} gets the ${c.group} demo`);
  const sentence = demoSentence(lead({ category: c.category }));
  assert.ok(sentence.includes(demos[c.group]), `${c.category} sentence has the ${c.group} demo`);
  // No other group's demo in this message, ever.
  for (const other of groups.filter((g) => g !== c.group)) {
    assert.ok(!sentence.includes(demos[other]), `${c.category} must not show the ${other} demo`);
    assert.notEqual(demoUrlFor(lead({ category: c.category })), demos[other], `${c.category} must not fall back to ${other}`);
  }
}

// The named failure: a food lead never gets the pet demo.
assert.ok(!demoSentence(lead({ category: 'Restaurants' })).includes(demos.pet));
assert.ok(!demoUrlFor(lead({ category: 'Restaurants' })).includes('four-paws'));

// Fitness no longer borrows the barbershop build.
assert.equal(demos.fitness, 'https://foundry-strength-spec-build-luo9ci.freebuff.site');
assert.ok(!demoSentence(lead({ category: 'Gyms' })).includes('elevate-barbershop'));

// Every channel uses the same group demo.
const foodLead: Lead = lead({ category: 'Restaurants' });
const foodOffer = scoreLead(foodLead).bestOffer;
const foodMail = buildDraft(foodLead, foodOffer, emailConfig);
assert.ok(foodMail && foodMail.body.includes(demos.food), 'email uses the food demo');
assert.ok(foodMail && !foodMail.body.includes(demos.pet), 'email does not use the pet demo');
assert.ok(buildFormMessage(foodLead, foodOffer).includes(demos.food), 'form message uses the food demo');
assert.ok(!buildFormMessage(foodLead, foodOffer).includes(demos.pet), 'form message does not use the pet demo');

const petLead: Lead = lead({ category: 'Pet care' });
assert.ok(callScript(petLead).includes(demos.pet), 'call script uses the pet demo');
assert.ok(!callScript(petLead).includes(demos.food), 'call script does not use the food demo');

const healthLead: Lead = lead({ category: 'Dentists' });
assert.ok(callScript(healthLead).includes(demos.health), 'call script uses the health demo');

// The groups that used to get no link now get their own demo in every channel.
for (const c of [
  { category: 'Auto repair', group: 'auto' },
  { category: 'Plumbers', group: 'home' },
  { category: 'Hardware store', group: 'retail' },
]) {
  const groupLead: Lead = lead({ category: c.category });
  const offer = scoreLead(groupLead).bestOffer;
  const mail = buildDraft(groupLead, offer, emailConfig);
  assert.ok(mail && mail.body.includes(demos[c.group]), `${c.category} email uses the ${c.group} demo`);
  assert.ok(callScript(groupLead).includes(demos[c.group]), `${c.category} call script uses the ${c.group} demo`);
  assert.ok(buildFormMessage(groupLead, offer).includes(demos[c.group]), `${c.category} form message uses the ${c.group} demo`);
  for (const other of groups.filter((g) => g !== c.group)) {
    assert.ok(!mail?.body.includes(demos[other]), `${c.category} email must not show the ${other} demo`);
    assert.ok(!callScript(groupLead).includes(demos[other]), `${c.category} call script must not show the ${other} demo`);
  }
}

pass('demo per trade: all eight groups have their own demo, every channel uses it, and no lead gets another group\'s demo');
