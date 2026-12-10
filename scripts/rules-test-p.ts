// 39. The command box: every command comes from config/commands.json. These
// tests walk the real file, prove a new command added there works with no code
// change, and check the forgiving name search.
import assert from 'node:assert/strict';
import { lead, pass } from './lib/testKit';
import { dashLeadFromLead } from '../src/lib/dash/model';
import { commandsConfig, helpLine, parseCommand, resolveName, type CommandsConfig } from '../src/lib/dash/commands';

const parse = (text: string) => parseCommand(text);

// A call sentence names the lead and the outcome.
const call = parse('call custom enterprise autobody, wants a quote');
assert.equal(call.kind, 'command');
if (call.kind === 'command') {
  assert.equal(call.action, 'log_call');
  assert.equal(call.fields.business, 'custom enterprise autobody');
  assert.equal(call.fields.outcome, 'quote');
}

// A call with no outcome still logs, as no answer.
const quiet = parse('called sarita');
assert.equal(quiet.kind, 'command');
if (quiet.kind === 'command') {
  assert.equal(quiet.fields.business, 'sarita');
  assert.equal(quiet.fields.outcome, 'no_answer');
}

// A deal sentence names the business, the amount and the stage.
const deal = parse('deal custom enterprise autobody 349 quoted');
assert.equal(deal.kind, 'command');
if (deal.kind === 'command') {
  assert.equal(deal.action, 'log_deal');
  assert.equal(deal.fields.business, 'custom enterprise autobody');
  assert.equal(deal.fields.amount, 349);
  assert.equal(deal.fields.stage, 'quoted');
}

// A deal sentence can name the deal by its amount and change its stage.
const stageOnly = parse('the 349 deal is won');
assert.equal(stageOnly.kind, 'command');
if (stageOnly.kind === 'command') {
  assert.equal(stageOnly.fields.business, '');
  assert.equal(stageOnly.fields.amount, 349);
  assert.equal(stageOnly.fields.stage, 'won');
}

// The number questions.
const week = parse('how much did i make this week');
const leadsToday = parse('how many leads today');
const emailsToday = parse('how many emails sent today');
const money = parse('show me the money');
for (const [result, metric] of [
  [week, 'won_week'],
  [leadsToday, 'leads_today'],
  [emailsToday, 'emails_today'],
  [money, 'money'],
] as const) {
  assert.equal(result.kind, 'command');
  if (result.kind === 'command') {
    assert.equal(result.action, 'answer_numbers');
    assert.equal(result.fields.metric, metric);
  }
}

// The list questions.
const noSite = parse('leads with no website in cleveland');
assert.equal(noSite.kind, 'command');
if (noSite.kind === 'command') {
  assert.equal(noSite.action, 'list_leads');
  assert.equal(noSite.fields.noWebsite, true);
  assert.equal(noSite.fields.city, 'cleveland');
  assert.equal(noSite.fields.count, 5);
  assert.equal(noSite.fields.mode, 'filter');
}
const ready = parse('who should i call');
assert.equal(ready.kind, 'command');
if (ready.kind === 'command') {
  assert.equal(ready.action, 'list_leads');
  assert.equal(ready.fields.mode, 'ready');
}
const top = parse('top 3 leads');
assert.equal(top.kind, 'command');
if (top.kind === 'command') assert.equal(top.fields.count, 3);

// The mark sentences, including the verb that is also the status.
const done = parse('mark sarita done');
const skip = parse('skip sarita');
const stop = parse('do not contact sarita');
for (const [result, status] of [
  [done, 'done'],
  [skip, 'skipped'],
  [stop, 'opted_out'],
] as const) {
  assert.equal(result.kind, 'command');
  if (result.kind === 'command') {
    assert.equal(result.action, 'mark_lead');
    assert.equal(result.fields.business, 'sarita');
    assert.equal(result.fields.status, status);
  }
}

// A sentence the config does not name is unknown, not an error.
assert.equal(parse('paint the fence blue').kind, 'unknown');
assert.equal(parse('').kind, 'empty');

// The help line names every command the file knows.
const help = helpLine();
for (const command of commandsConfig.commands) assert.ok(help.includes(command.title), command.title);
assert.ok(help.startsWith('I can '));
assert.ok(help.endsWith('.'));

// A new command added to the file works with no code change: it reuses an
// existing action and field types.
const extended: CommandsConfig = {
  ...commandsConfig,
  commands: [
    ...commandsConfig.commands,
    {
      name: 'log_visit',
      title: 'log a visit',
      action: 'log_call',
      match: ['visited', 'stopped by'],
      fields: {
        business: { type: 'business', after: ['visited', 'stopped by'] },
        outcome: { type: 'choice', map: { 'wants a quote': 'quote', 'not interested': 'not_interested' }, default: 'no_answer' },
      },
      required: ['business'],
    },
  ],
};
const visit = parseCommand('visited sarita, wants a quote', extended);
assert.equal(visit.kind, 'command');
if (visit.kind === 'command') {
  assert.equal(visit.name, 'log_visit');
  assert.equal(visit.action, 'log_call');
  assert.equal(visit.fields.business, 'sarita');
  assert.equal(visit.fields.outcome, 'quote');
}
assert.ok(helpLine(extended).includes('log a visit'));

// The name search is forgiving and asks when two names fit.
const leads = [
  dashLeadFromLead(lead({ id: 'a', business: "Sarita's Cafe", phone: '(216) 555-0101', neighborhood: 'Cleveland, OH' })),
  dashLeadFromLead(lead({ id: 'b', business: 'Sarita Bakery', phone: '(216) 555-0102', neighborhood: 'Cleveland, OH' })),
  dashLeadFromLead(lead({ id: 'c', business: 'Boro Bakery', phone: '(216) 555-0103', neighborhood: 'Cleveland, OH' })),
];
const both = resolveName(leads, 'sarita');
assert.equal(both.best, null);
assert.deepEqual(both.candidates.map((row) => row.business).sort(), ["Sarita's Cafe", 'Sarita Bakery'].sort());
const one = resolveName(leads, 'boro');
assert.equal(one.best?.business, 'Boro Bakery');
const none = resolveName(leads, 'paint shop');
assert.equal(none.best, null);
assert.deepEqual(none.candidates, []);

pass('command box: commands, fields and help come from config/commands.json, and a new command needs no code');
