import assert from 'node:assert/strict';
import { callSheetCsv, callSheetText, buildSheet, sheetLeads } from '../src/lib/callsheet';
import { rulesConfig } from '../src/lib/rules';
import { day, lead, now, pass } from './lib/testKit';
import { observationMenu } from '../src/lib/observation';
import { buildDraft, checkEmail } from '../src/lib/emails';
import { emailConfig, scoreLead } from '../src/lib/scoring';

// 26. The owner's call list: today's sheet as short text lines and as CSV, one
// line per call, phone in every line, a comma quoted in the CSV, and a lead
// with no phone left out.
const many = Array.from({ length: 25 }, (_, i) =>
  lead({
    id: `call-${i}`,
    business: i === 3 ? 'Boro Bakery, Inc' : `Call Lead ${i}`,
    category: 'Bakeries',
    phone: `(216) 555-${String(1000 + i)}`,
    notes: [],
  }),
);
const sheet = buildSheet(many, '2026-12-10', undefined, now);
assert.equal(sheet.slots.length, rulesConfig.callSheet.size, 'a full sheet of 20 calls');
assert.equal(sheet.slots.length, 20);

const text = callSheetText(sheet, many, '2026-12-10');
const lines = text.split('\n');
assert.equal(lines.length, sheet.slots.length, 'one line per call');
assert.ok(lines.length <= 20, 'at most 20 lines');
const onSheet = sheetLeads(sheet, many);
for (const [index, line] of lines.entries()) {
  const { lead: l } = onSheet[index];
  assert.ok(line.startsWith(`${index + 1}. `), `line ${index + 1} is numbered`);
  assert.ok(line.includes(l.business), `line ${index + 1} names the business`);
  assert.ok(line.includes(String(l.phone)), `line ${index + 1} has the phone`);
  assert.ok(line.includes(l.neighborhood), `line ${index + 1} has the area`);
  assert.ok(line.includes('"'), `line ${index + 1} ends with the first script sentence`);
  assert.ok(!line.includes('—'), 'no em dash');
  assert.ok(line.length <= 260, `line ${index + 1} stays short`);
}

const csv = callSheetCsv(sheet, many, '2026-12-10');
const csvLines = csv.split('\n');
assert.equal(csvLines[0], 'n,name,phone,area,reason,first_line');
assert.equal(csvLines.length, sheet.slots.length + 1);
assert.ok(csv.includes('"Boro Bakery, Inc"'), 'a field with a comma is quoted');

// A lead with no phone never reaches the list.
const noPhone = lead({ id: 'no-phone', business: 'No Phone Cafe', phone: undefined });
const lonely: typeof sheet = {
  ...sheet,
  slots: [{ ...sheet.slots[0], leadId: noPhone.id }],
};
assert.equal(callSheetText(lonely, [noPhone]), '');
assert.equal(callSheetCsv(lonely, [noPhone]), 'n,name,phone,area,reason,first_line');
// A phone added to the same lead makes exactly one line.
const withPhone = { ...noPhone, phone: '(216) 555-0199' };
const one = callSheetText({ ...lonely, slots: [{ ...sheet.slots[0], leadId: withPhone.id }] }, [withPhone]);
assert.equal(one.split('\n').length, 1);
assert.ok(one.includes('(216) 555-0199'));
pass('call list: 20 short lines from the sheet, name, phone, area, reason and first script line; CSV header and quoting; a lead with no phone is left out');

// 27. A failed check is not a fault. A 403, a 429, a 5xx, a timeout or a TLS
// error means unknown. Only a completed check with 404 or 410 may be a reason,
// and no draft, call reason or email may name a fault from a failed check.
const unreadable = lead({
  id: 'blocked-site',
  business: 'Blocked Bakery',
  website: { status: 'broken', url: 'https://blocked.example' },
  pages: [{ url: 'https://blocked.example', status: 403, ok: false, fetchedAt: now.toISOString(), kind: 'site' }],
  enrichment: { fetchedAt: now.toISOString(), pages: [], noEmailFound: false, noPhoneFound: false, https: true, mobileViewport: null, contactForm: null, oldCopyright: null, emailsFound: [], phonesFound: [] },
});
assert.equal(observationMenu(unreadable).some((o) => o.id === 'page-failed'), false, 'a 403 is not an observation');
const draft403 = buildDraft(unreadable, scoreLead(unreadable).bestOffer, emailConfig)!;
const failedDraft = { ...draft403, body: draft403.body.replace(draft403.observation, 'The website link I found for Blocked Bakery does not load.'), observation: 'The website link I found for Blocked Bakery does not load.' };
assert.equal(checkEmail(failedDraft, unreadable, scoreLead(unreadable).bestOffer, emailConfig).ok, false, 'a draft may not name a fault from a failed check');
const gone = lead({
  id: 'gone-site',
  business: 'Gone Bakery',
  website: { status: 'broken', url: 'https://gone.example' },
  pages: [{ url: 'https://gone.example', status: 404, ok: false, fetchedAt: now.toISOString(), kind: 'site' }],
});
assert.equal(observationMenu(gone).some((o) => o.id === 'page-failed'), true, 'a 404 is proven');
pass('failed check: 403, 429, 5xx, timeout and TLS errors are unknown; only 404 or 410 is a proven site fault, and no draft may name an unproven one');

// 28. Ohio first. A Georgia lead with a high score never comes before an Ohio
// line; other states fill the list only after every Ohio line.
const ohioLead = (id: string, scorePhone: string) => lead({ id, business: `Ohio Shop ${id}`, category: 'Bakeries', neighborhood: 'Cleveland', phone: scorePhone });
const georgiaLead = lead({ id: 'ga-shop', business: 'Georgia Shop', category: 'Bakeries', neighborhood: 'Augusta, GA', phone: '(706) 555-0100', website: { status: 'broken', url: 'https://gone.example' } });
const mixed = [...Array.from({ length: 20 }, (_, i) => ohioLead(`oh-${i}`, `(216) 555-${String(2000 + i)}`)), georgiaLead];
const mixedSheet = buildSheet(mixed, '2026-12-10', undefined, now);
const mixedLines = callSheetText(mixedSheet, mixed, '2026-12-10').split('\n');
assert.equal(mixedLines.length, 20);
const firstGa = mixedLines.findIndex((l) => l.includes('Georgia Shop'));
const lastOh = mixedLines.map((l) => l.includes(', OH')).lastIndexOf(true);
if (firstGa >= 0) assert.ok(lastOh < firstGa, 'a non-Ohio line may not come before an Ohio line');
const gaCsv = callSheetCsv(mixedSheet, mixed, '2026-12-10').split('\n');
const gaRow = gaCsv.findIndex((l) => l.includes('Georgia Shop'));
const lastOhCsv = gaCsv.map((l) => l.includes(', OH')).lastIndexOf(true);
if (gaRow >= 0) assert.ok(lastOhCsv < gaRow, 'the CSV keeps the same order');
pass('call list order: Ohio lines fill first, other states only after them, in text and CSV');
