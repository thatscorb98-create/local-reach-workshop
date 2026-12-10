import assert from 'node:assert/strict';
import { callSheetCsv, callSheetText, buildSheet, sheetLeads } from '../src/lib/callsheet';
import { rulesConfig } from '../src/lib/rules';
import { day, lead, now, pass } from './lib/testKit';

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
