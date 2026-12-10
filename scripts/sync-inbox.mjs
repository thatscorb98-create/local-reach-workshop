#!/usr/bin/env node
// Read the AgentMail inbox and record replies, bounces and opt-outs on leads.
// Match is by sender address against the lead's email on file, so unrelated
// mail can never change a lead. Run: npm run sync:inbox
//
//   node scripts/sync-inbox.mjs --dry-run   print what would change
import { loadEnv, requireValue, value } from './lib/env.mjs';
import { loadLeads, saveLead, storageName } from './lib/leadsStore.mjs';

await loadEnv();

const dryRun = process.argv.includes('--dry-run');
const apiKey = requireValue('AGENTMAIL_API_KEY', 'add it to .env');
const inbox = requireValue('AGENTMAIL_INBOX_ID', 'add the inbox address to .env');

const res = await fetch(`https://api.agentmail.to/v0/inboxes/${encodeURIComponent(inbox)}/messages?limit=100`, {
  headers: { authorization: `Bearer ${apiKey}`, accept: 'application/json' },
});
if (!res.ok) {
  const body = await res.text().catch(() => '');
  console.error(`AgentMail ${res.status}: ${body.slice(0, 200)}`);
  process.exit(1);
}
const data = await res.json();
const messages = Array.isArray(data) ? data : Array.isArray(data.messages) ? data.messages : [];

const { leads, storage } = await loadLeads();
const byEmail = new Map(leads.filter((l) => l.email).map((l) => [l.email.toLowerCase(), l]));

function addressOf(raw) {
  if (!raw) return '';
  if (typeof raw === 'string') {
    const m = raw.match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i);
    return m ? m[0].toLowerCase() : '';
  }
  if (typeof raw === 'object') {
    if (Array.isArray(raw)) return addressOf(raw[0]);
    return String(raw.address ?? raw.email ?? raw.value ?? '').toLowerCase();
  }
  return '';
}

const ourAddresses = new Set([addressOf(inbox), addressOf(value('MAIL_FROM_EMAIL'))].filter(Boolean));
const BOUNCE = /\b(undeliverable|delivery (?:status notification|failed)|mail delivery failed|address (?:not found|rejected)|bounce)\b/i;
const OPTOUT = /\b(stop|unsubscribe|remove me|do not contact|don't contact|opt out|take me off)\b/i;

let replies = 0;
let bounces = 0;
let optOuts = 0;
let skipped = 0;

for (const msg of messages) {
  const from = addressOf(msg.from);
  if (!from || ourAddresses.has(from)) continue;
  const lead = byEmail.get(from);
  if (!lead) {
    skipped++;
    continue;
  }
  const subject = String(msg.subject ?? '');
  const body = String(msg.preview ?? msg.text ?? msg.snippet ?? '');
  const labels = (Array.isArray(msg.labels) ? msg.labels : []).map((l) => (typeof l === 'string' ? l : l?.name ?? '')).join(' ').toLowerCase();
  const at = new Date(msg.timestamp ?? msg.created_at ?? Date.now()).toISOString();

  if (BOUNCE.test(`${subject} ${body}`) || labels.includes('bounce') || labels.includes('failed')) {
    if (lead.bouncedAt) continue;
    bounces++;
    console.log(`  bounce    ${lead.business}`);
    if (!dryRun) await saveLead({ ...lead, status: 'bounced', bouncedAt: at, doNotContact: true });
    continue;
  }
  if (OPTOUT.test(body.slice(0, 600))) {
    if (lead.doNotContact) continue;
    optOuts++;
    console.log(`  opt-out   ${lead.business}`);
    if (!dryRun) await saveLead({ ...lead, status: 'opted_out', doNotContact: true });
    continue;
  }
  if (lead.repliedAt) continue;
  replies++;
  console.log(`  reply     ${lead.business}`);
  if (!dryRun) await saveLead({ ...lead, status: 'replied', repliedAt: at });
}

console.log(
  `\n${messages.length} messages read · ${replies} reply, ${bounces} bounce, ${optOuts} opt-out${dryRun ? ' (dry run, nothing saved)' : ''}. ${skipped} from addresses not on a lead.`,
);
console.log(`Storage: ${storage}. Replied and opted-out leads are held out of every later batch.`);
