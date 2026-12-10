#!/usr/bin/env node
// Read the AgentMail inbox and record replies, bounces and opt-outs on leads.
// Each reply is saved with the lead, flagged when it asks for a price or a call,
// and a short answer is drafted for Corbin to send himself. Nothing is sent.
//
//   npm run sync:inbox
//   npm run sync:inbox -- --dry-run   print what would change
import { loadEnv, requireValue, value } from './lib/env.mjs';
import { loadLeads, saveLead } from './lib/leadsStore.mjs';
import { recordReply } from '../src/lib/replies';
import type { Lead } from '../src/lib/types';

await loadEnv();

type MailMessage = {
  from?: unknown;
  subject?: unknown;
  preview?: unknown;
  text?: unknown;
  snippet?: unknown;
  labels?: unknown;
  timestamp?: unknown;
  created_at?: unknown;
};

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
const data = (await res.json()) as { messages?: MailMessage[] } | MailMessage[];
const messages: MailMessage[] = Array.isArray(data) ? data : Array.isArray(data.messages) ? data.messages : [];

const { leads } = await loadLeads();
const typedLeads = leads as Lead[];
const byEmail = new Map(typedLeads.filter((l) => l.email).map((l) => [(l.email as string).toLowerCase(), l]));

function addressOf(raw: unknown): string {
  if (!raw) return '';
  if (typeof raw === 'string') {
    const m = raw.match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i);
    return m ? m[0].toLowerCase() : '';
  }
  if (Array.isArray(raw)) return addressOf(raw[0]);
  if (typeof raw === 'object') {
    const obj = raw as { address?: unknown; email?: unknown; value?: unknown };
    return String(obj.address ?? obj.email ?? obj.value ?? '').toLowerCase();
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
let askingPrice = 0;
let askingCall = 0;

for (const msg of messages) {
  const from = addressOf(msg.from);
  if (!from || ourAddresses.has(from)) continue;
  const lead = byEmail.get(from);
  if (!lead) {
    skipped++;
    continue;
  }
  const subject = String(msg.subject ?? '');
  const body = String(msg.text ?? msg.preview ?? msg.snippet ?? '');
  const labels = (Array.isArray(msg.labels) ? msg.labels : [])
    .map((l) => (typeof l === 'string' ? l : ((l as { name?: string })?.name ?? '')))
    .join(' ')
    .toLowerCase();
  const at = new Date((msg.timestamp ?? msg.created_at ?? Date.now()) as string | number).toISOString();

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

  const known = lead.replies ?? [];
  if (known.some((r) => r.at === at && r.from === from)) continue;

  const record = recordReply(lead, { from, subject, text: body, at });
  replies++;
  if (record.asksPrice) askingPrice++;
  if (record.asksCall) askingCall++;
  const flags = [record.asksPrice ? 'price' : '', record.asksCall ? 'call' : ''].filter(Boolean).join(' + ');
  console.log(`  reply     ${lead.business}${flags ? ` — asked for ${flags}` : ''}`);
  console.log(
    record.draft
      .split('\n')
      .map((line) => `            ${line}`)
      .join('\n'),
  );
  if (!dryRun) {
    await saveLead({
      ...lead,
      status: 'replied',
      repliedAt: lead.repliedAt ?? at,
      replies: [...known, record],
    });
  }
}

console.log(
  `\n${messages.length} messages read · ${replies} repl${replies === 1 ? 'y' : 'ies'} (${askingPrice} asked for a price, ${askingCall} asked for a call), ${bounces} bounce, ${optOuts} opt-out${dryRun ? ' (dry run, nothing saved)' : ''}. ${skipped} from addresses not on a lead.`,
);
console.log('Replies are saved with the lead and drafted for Corbin to send by hand. Nothing is sent automatically.');
