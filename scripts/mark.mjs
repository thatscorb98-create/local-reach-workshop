#!/usr/bin/env node
// Mark one lead by hand. No API key needed.
//   node scripts/mark.mjs --lead "Joe's Deli" --replied
//   node scripts/mark.mjs --lead search-joe-s-deli-cleveland --do-not-contact
//   node scripts/mark.mjs --lead "Joe's Deli" --new
// Flags: --replied --bounced --do-not-contact --new --opt-out
import { loadEnv, parseFlags } from './lib/env.mjs';
import { loadLeads, saveLead, storageName } from './lib/leadsStore.mjs';

await loadEnv();
const flags = parseFlags(process.argv.slice(2));
const target = flags.lead;
if (!target || typeof target !== 'string') {
  console.error('Usage: node scripts/mark.mjs --lead <id or business> [--replied|--bounced|--do-not-contact|--new]');
  process.exit(1);
}

const actions = ['replied', 'bounced', 'do-not-contact', 'opt-out', 'new'].filter((a) => flags[a]);
if (actions.length !== 1) {
  console.error('Choose exactly one action: --replied, --bounced, --do-not-contact, --opt-out or --new.');
  process.exit(1);
}

const { leads, storage } = await loadLeads();
const wanted = target.trim().toLowerCase();
const lead = leads.find((l) => l.id === target || l.business.trim().toLowerCase() === wanted);
if (!lead) {
  console.error(`No lead matches "${target}" in ${storage}. Nothing changed.`);
  process.exit(1);
}

const at = new Date().toISOString();
const action = actions[0];
const next = { ...lead };
if (action === 'replied') {
  next.status = 'replied';
  next.repliedAt = at;
} else if (action === 'bounced') {
  next.status = 'bounced';
  next.bouncedAt = at;
  next.doNotContact = true;
} else if (action === 'do-not-contact' || action === 'opt-out') {
  next.status = 'opted_out';
  next.doNotContact = true;
} else {
  next.status = 'new';
  delete next.repliedAt;
  delete next.bouncedAt;
  next.doNotContact = false;
}

await saveLead(next);
console.log(`${lead.business}: ${action}. Storage: ${storage}. This lead is now ${next.doNotContact ? 'held out of every batch' : 'open again'}.`);
