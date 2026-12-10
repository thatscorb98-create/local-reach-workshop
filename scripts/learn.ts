#!/usr/bin/env node
// Weekly learner. Reads the send log and lead outcomes, then promotes the best
// value in each bucket when that bucket has at least 30 sends. Every change is
// logged with before/after numbers in config/experiments.json.
//
//   npm run learn              apply changes
//   npm run learn -- --dry-run show what would change
//
// It never changes a price or a price floor (config/rules.json learning.neverChange).
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { loadEnv, root } from './lib/env.mjs';
import { loadLeads, readSendLog } from './lib/leadsStore.mjs';
import { writeJsonAtomic } from './lib/store.mjs';
import { assertConfig, rulesConfig, type ExperimentsConfig } from '../src/lib/rules';
import { learn, summarizeBuckets, type LearningSend } from '../src/lib/experiments';

await loadEnv();
assertConfig();

const dryRun = process.argv.includes('--dry-run');
const { leads } = await loadLeads();
const log = await readSendLog();
const byId = new Map(leads.map((l) => [l.id, l]));

const sends: LearningSend[] = log
  .filter((r) => r.ok)
  .map((r) => {
    const lead = byId.get(r.leadId);
    if (!lead) return null;
    const at = new Date(r.at);
    const outcome: LearningSend['outcome'] = lead.status === 'replied' ? 'replied' : lead.status === 'bounced' ? 'bounced' : 'no_reply';
    return {
      category: lead.category || 'unknown',
      country: lead.countryCode || lead.country || 'unknown',
      offer: r.offerId || 'unknown',
      variant: String(r.variant ?? 0),
      weekday: at.toLocaleDateString('en-US', { weekday: 'long' }),
      hour: String(at.getHours()),
      subjectStyle: r.subjectStyle || 'plain',
      openingStyle: r.openingStyle || 'greeting',
      outcome,
    };
  })
  .filter((r): r is LearningSend => Boolean(r));

console.log(`Learner: ${sends.length} sent emails, ${leads.filter((l) => l.repliedAt).length} replies, ${leads.filter((l) => l.bouncedAt).length} bounces.`);
for (const bucket of summarizeBuckets(sends)) {
  const cells = bucket.cells.map((c) => `${c.value}=${c.replies}/${c.sends}`).join(', ') || 'no data';
  console.log(`  ${bucket.bucket}: ${cells}${bucket.ready ? '' : ` (needs ${rulesConfig.learning.minSendsPerBucket} in one value)`}`);
}

const file = path.join(root, 'config', 'experiments.json');
const current = JSON.parse(await readFile(file, 'utf8')) as ExperimentsConfig;
const next = learn(sends, current);
const changed = next.log.length - current.log.length;

if (!changed) {
  console.log(`\nNo bucket reached ${rulesConfig.learning.minSendsPerBucket} sends, or the winner is already active. Nothing changed.`);
  process.exit(0);
}
for (const entry of next.log.slice(current.log.length)) {
  console.log(`  ${entry.action} ${entry.bucket}: ${entry.from ?? 'none'} → ${entry.to} (${Math.round(entry.before * 100)}% → ${Math.round(entry.after * 100)}% over ${entry.sends} sends)`);
}
if (dryRun) {
  console.log('\nDry run: config/experiments.json was not changed.');
  process.exit(0);
}
await writeJsonAtomic(file, next);
console.log(`\nSaved ${changed} change(s) to config/experiments.json. Prices and floors were not touched.`);
