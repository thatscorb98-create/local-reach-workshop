#!/usr/bin/env node
// Move every lead that is not in Ohio out of the working file.
//
//   npm run archive:outside -- --dry-run
//   npm run archive:outside
//
// The working file is Ohio only. A lead filed in another state, or with no state
// on its record, is moved to data/outside-ohio-archived.json. Nothing is deleted:
// the archive keeps the records, merged by id, so a later pass can look at them.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { loadEnv, root } from './lib/env.mjs';
import { loadLeads } from './lib/leadsStore.mjs';
import { saveStore, writeJsonAtomic } from './lib/store.mjs';
import { stateCode } from '../src/lib/place';
import type { Lead } from '../src/lib/types';

await loadEnv();

const dryRun = process.argv.includes('--dry-run');
const archiveFile = path.join(root, 'data', 'outside-ohio-archived.json');

const { leads } = (await loadLeads()) as { leads: Lead[] };
const isOhio = (lead: Lead): boolean => {
  const parts = String(lead.neighborhood ?? '').split(',');
  return parts.length > 1 && stateCode(parts[1]) === 'OH';
};

const keep: Lead[] = [];
const moved: Lead[] = [];
for (const lead of leads) (isOhio(lead) ? keep : moved).push(lead);

let archived: Lead[] = [];
try {
  const raw = JSON.parse(await readFile(archiveFile, 'utf8')) as { leads?: Lead[] } | Lead[];
  archived = Array.isArray(raw) ? raw : (raw.leads ?? []);
} catch {
  archived = [];
}
const byId = new Map(archived.map((lead) => [lead.id, lead]));
for (const lead of moved) byId.set(lead.id, lead);
const nextArchive = [...byId.values()];

if (!dryRun) {
  // Archive first, then replace the list. The moved rows are in the archive, so
  // the shrink is deliberate; the store writer still merges by id by default.
  await writeJsonAtomic(archiveFile, {
    at: new Date().toISOString(),
    reason: 'Address state is not Ohio, so the lead cannot enter the Ohio working file.',
    leads: nextArchive,
  });
  await saveStore(keep, { replace: true, allowShrink: true, label: 'archive:outside' });
}

const states: Record<string, number> = {};
for (const lead of moved) {
  const parts = String(lead.neighborhood ?? '').split(',');
  const key = parts.length > 1 ? stateCode(parts[1]) || 'unknown' : 'no state on record';
  states[key] = (states[key] ?? 0) + 1;
}

console.log(`Outside Ohio: ${moved.length} moved, ${keep.length} kept in the working file.`);
console.log(`States moved: ${Object.entries(states).map(([s, n]) => `${s} ${n}`).join(' · ') || 'none'}.`);
console.log(`Archive: data/outside-ohio-archived.json now holds ${nextArchive.length} leads.${dryRun ? ' DRY RUN: no file was changed.' : ''}`);
