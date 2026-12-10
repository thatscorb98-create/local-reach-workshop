#!/usr/bin/env node
// Junk gate: remove the rows that are not businesses from the working file.
//
//   npm run junk:gate -- --dry-run   show what would be rejected
//   npm run junk:gate                archive the rejects, then remove them
//
// The email queue and the call list already refuse these rows. This script is
// the one-time clean-up: it archives every rejected row with its reason to
// data/rejected-junk.json (local, gitignored), then rewrites the store without
// them. Nothing is deleted: the archive holds the full record.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { loadEnv, root } from './lib/env.mjs';
import { loadLeads, storageName } from './lib/leadsStore.mjs';
import { saveStore, writeJsonAtomic } from './lib/store.mjs';
import { junkTally } from '../src/lib/junk';
import type { Lead } from '../src/lib/types';

await loadEnv();

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const archiveFile = path.join(root, 'data', 'rejected-junk.json');

if (storageName() === 'supabase') {
  console.log('Supabase storage is on. The junk gate writes the local file, so it did nothing.');
  process.exit(0);
}

const { leads } = (await loadLeads()) as { leads: Lead[] };
const { clean, rejected, counts } = junkTally(leads);

console.log(`Junk gate: ${leads.length} read · ${clean.length} clean · ${rejected.length} rejected.`);
for (const [reason, count] of Object.entries(counts).sort((a, b) => b[1] - a[1])) {
  console.log(`  ${String(count).padStart(3)}  ${reason}`);
}
if (rejected.length) {
  console.log('');
  for (const row of rejected.slice(0, 40)) {
    const site = row.lead.website?.url ?? row.lead.email ?? 'no site or email';
    console.log(`  ${row.lead.business} (${row.lead.neighborhood || 'no place'}) — ${row.reason} — ${site}`);
  }
  if (rejected.length > 40) console.log(`  … ${rejected.length - 40} more`);
}

if (!rejected.length) {
  console.log('Nothing to reject. The store was not changed.');
  process.exit(0);
}
if (dryRun) {
  console.log('\nDry run: no file was written.');
  process.exit(0);
}

// Archive first. The archive keeps every row with the reason, so the shrink is
// deliberate and the guard allows it.
interface Archive {
  at: string;
  note: string;
  leads: (Lead & { junkReason?: string })[];
}
let archive: Archive = { at: '', note: '', leads: [] };
try {
  const raw = JSON.parse(await readFile(archiveFile, 'utf8')) as Partial<Archive> | Lead[];
  archive = {
    at: (Array.isArray(raw) ? '' : raw.at) ?? '',
    note: (Array.isArray(raw) ? '' : raw.note) ?? '',
    leads: Array.isArray(raw) ? raw : Array.isArray(raw.leads) ? raw.leads : [],
  };
} catch {
  // No archive yet.
}
const byId = new Map(archive.leads.map((lead) => [lead.id, lead]));
for (const { lead, reason } of rejected) byId.set(lead.id, { ...lead, junkReason: reason });
await writeJsonAtomic(archiveFile, {
  at: new Date().toISOString(),
  note: 'Rows the junk gate rejected. They are kept here and never deleted; the working file no longer holds them.',
  leads: [...byId.values()].sort((a, b) => String(a.business ?? '').localeCompare(String(b.business ?? ''))),
});

const saved = await saveStore(clean, {
  replace: true,
  allowShrink: true,
  label: 'junk gate',
});
console.log(`\nSaved ${saved.count} leads to the working file (was ${saved.previous}).`);
console.log(`Archive: data/rejected-junk.json now holds ${byId.size} rows (local only). Nothing was deleted.`);
