#!/usr/bin/env node
// Rebuild today's call sheet from the leads file and print it.
//
//   npm run call:sheet
//
// The sheet holds at most 20 calls: hot leads first, then warm leads with a
// phone, Ohio first. The same text the Calls page shows is written to
// data/call-sheet-<date>.txt and the slots to data/call-sheet-<date>.json.
// Both stay local: they are real business names.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { loadEnv, root } from './lib/env.mjs';
import { loadLeads } from './lib/leadsStore.mjs';
import { buildSheet, callSheetText, isOhio, sheetLeads } from '../src/lib/callsheet';
import { rulesConfig } from '../src/lib/rules';
import { isTollFree } from '../src/lib/place';
import type { Lead } from '../src/lib/types';

await loadEnv();

const { leads, storage } = (await loadLeads()) as { leads: Lead[]; storage: string };
const date = new Date().toISOString().slice(0, 10);

// A lead filed as Ohio with a phone from another state is a data fault from an
// old finder run. It does not go on an Ohio call sheet. A toll-free number fits
// any state and stays.
const OHIO_AREA = new Set(['216', '220', '234', '283', '330', '380', '419', '440', '513', '567', '614', '740', '937']);
const wrongState = (lead: Lead): boolean => {
  const filedOhio = /,\s*oh$/i.test(String(lead.neighborhood ?? ''));
  const digits = String(lead.phone ?? '').replace(/\D/g, '').replace(/^1/, '');
  if (!filedOhio || digits.length < 10) return false;
  if (isTollFree(lead.phone)) return false;
  return !OHIO_AREA.has(digits.slice(0, 3));
};
const dropped = (leads as Lead[]).filter(wrongState).length;
const sheet = buildSheet((leads as Lead[]).filter((l) => !wrongState(l)), date);
const lines = callSheetText(sheet, leads as Lead[], date).split('\n').filter(Boolean);
const rows = sheetLeads(sheet, leads as Lead[]);

// Cleveland and its suburbs: the Greater Cleveland towns on the Ohio list.
const CLEVELAND_SUBURBS = new Set(
  [
    'Cleveland',
    'Lakewood',
    'Parma',
    'Euclid',
    'Cleveland Heights',
    'Shaker Heights',
    'Garfield Heights',
    'Maple Heights',
    'Middleburg Heights',
    'Brook Park',
    'Berea',
    'Strongsville',
    'North Olmsted',
    'Westlake',
    'Rocky River',
    'Fairview Park',
    'Mayfield Heights',
    'South Euclid',
    'Lyndhurst',
    'Beachwood',
    'Solon',
    'Mentor',
    'Willoughby',
  ].map((c) => c.toLowerCase()),
);
const cityOf = (lead: Lead): string => String(lead.neighborhood ?? '').split(',')[0].trim().toLowerCase();
const nearCleveland = rows.filter(({ lead }) => CLEVELAND_SUBURBS.has(cityOf(lead))).length;
const ohio = rows.filter(({ lead }) => isOhio(lead)).length;

await mkdir(path.join(root, 'data'), { recursive: true });
await writeFile(
  path.join(root, 'data', `call-sheet-${date}.json`),
  `${JSON.stringify({ date, size: sheet.slots.length, ohio, nearCleveland, slots: sheet.slots }, null, 2)}\n`,
  'utf8',
);
await writeFile(path.join(root, 'data', `call-sheet-${date}.txt`), `${lines.join('\n')}\n`, 'utf8');

console.log(`Call sheet ${date}: ${sheet.slots.length} of ${rulesConfig.callSheet.size} · ${ohio} in Ohio · ${nearCleveland} in Cleveland and its suburbs${sheet.short ? ' · SHORT' : ''}.`);
if (dropped) console.log(`Left off: ${dropped} leads filed as Ohio with a phone from another state (old finder fault).`);
console.log(`Storage: ${storage}. Written to data/call-sheet-${date}.txt (local only).\n`);
for (const line of lines) console.log(line);
