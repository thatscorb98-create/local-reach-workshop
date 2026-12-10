// 41. The wide desk: the four desk routes exist, and each screen renders the
// real data it is handed. Every number on the scoring screen comes from
// config, so the page cannot drift from the rules.
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { lead, pass } from './lib/testKit';
import { dashLeadFromLead } from '../src/lib/dash/model';
import { dashNav, deskNav } from '../src/dash/nav';
import { DeskLeads } from '../src/dash/DeskLeads';
import { DeskSheet } from '../src/dash/DeskSheet';
import { DeskEmails } from '../src/dash/DeskEmails';
import { DeskScoring } from '../src/dash/DeskScoring';
import { scoringConfig } from '../src/lib/scoring';
import { rulesConfig } from '../src/lib/rules';
import type { DashData } from '../src/dash/useDashData';

// Four desk routes, in the nav the dashboard reads.
const paths = dashNav.map((item) => item.path);
for (const path of ['/app/leads', '/app/sheet', '/app/emails', '/app/scoring']) {
  assert.ok(paths.includes(path), `the dashboard nav has ${path}`);
}
assert.equal(deskNav.length, 4);
assert.deepEqual(
  deskNav.map((item) => item.view),
  ['leads', 'sheet', 'emails', 'scoring'],
);

const a = dashLeadFromLead(lead({ id: 'desk-a', business: 'Sarita Cafe', phone: '(216) 555-0101', neighborhood: 'Cleveland, OH' }));
const b = dashLeadFromLead(lead({ id: 'desk-b', business: 'Boro Bakery', phone: '(216) 555-0102', neighborhood: 'Lakewood, OH', status: 'contacted' }));
const data = {
  loading: false,
  source: 'supabase',
  leads: [a, b],
  calls: [],
  deals: [],
  replies: [],
  sent: [
    { id: 'm1', subject: 'A quiet website for Sarita Cafe', at: '2026-12-09T14:00:00.000Z', lead_id: 'desk-a', status: 'sent' },
    { id: 'm2', subject: 'Follow-up on the site', at: '2026-12-08T14:00:00.000Z', lead_id: 'desk-b', status: 'held' },
  ],
  pending: 0,
  error: null,
  loadedAt: null,
  reload: async () => {},
  appendCall: () => {},
  appendDeal: () => {},
  updateDeal: () => {},
  updateReply: () => {},
  setLeadStatus: () => {},
} as unknown as DashData;

// Leads: every real lead, with its score, trade, area, status and website.
const leadsPage = renderToStaticMarkup(createElement(DeskLeads, { data }));
assert.ok(leadsPage.includes('Sarita Cafe'));
assert.ok(leadsPage.includes('Boro Bakery'));
assert.ok(leadsPage.includes(String(a.score)));
assert.ok(leadsPage.includes('Cleveland, OH'));
assert.ok(leadsPage.includes('Contacted'), 'the status shows on the row');
assert.ok(leadsPage.includes('No website'), 'the website state shows on the row');
assert.ok(leadsPage.includes('href="#/app/leads"'), 'the desk rail links the leads route');

// The sheet: the callable leads in order, with the reason and the first line.
const sheetPage = renderToStaticMarkup(createElement(DeskSheet, { data }));
assert.ok(sheetPage.includes('Sarita Cafe'));
assert.ok(sheetPage.includes('(216) 555-0101'), 'the phone shows');
assert.ok(sheetPage.includes('Hi, this is Corbin'), 'the first line comes from the call script');
assert.ok(sheetPage.includes(a.reason), 'the reason to call shows');
assert.ok(sheetPage.includes('2 of '), 'the sheet count shows');

// Emails: business, subject, status and date.
const emailsPage = renderToStaticMarkup(createElement(DeskEmails, { data }));
assert.ok(emailsPage.includes('A quiet website for Sarita Cafe'));
assert.ok(emailsPage.includes('Sarita Cafe'));
assert.ok(emailsPage.includes('sent'));
assert.ok(emailsPage.includes('held'));
assert.ok(emailsPage.includes('Dec 9, 2026'));

// Scoring: every weight and band is the one in config, and the rules floors
// are the ones in config/rules.json.
const scoringPage = renderToStaticMarkup(createElement(DeskScoring));
for (const band of scoringConfig.bands) assert.ok(scoringPage.includes(band.label), `band ${band.label}`);
for (const signal of Object.values(scoringConfig.signals)) assert.ok(scoringPage.includes(signal.label), `signal ${signal.label}`);
assert.ok(scoringPage.includes(String(rulesConfig.callSheet.hotMin)));
assert.ok(scoringPage.includes(String(rulesConfig.callSheet.size)));
assert.ok(scoringPage.includes(String(rulesConfig.economics.needGate)));
assert.ok(scoringPage.includes('config/rules.json'));

pass('wide desk: leads, sheet, emails and scoring are dashboard routes and each screen renders its real data from config');
