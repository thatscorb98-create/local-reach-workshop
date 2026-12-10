#!/usr/bin/env node
// One real test message through the configured sender, so the whole delivery
// path can be seen working before a batch goes out.
//
//   npm run test:mail
//   npm run test:mail -- --to thatscorb98@gmail.com
//
// It never emails a lead: an address that appears on a lead is refused. The
// message holds no lead data.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { loadEnv, root } from './lib/env.mjs';
import { mailConfig, sendMail, fromHeader } from './lib/mailer.mjs';
import { emailConfig } from '../src/lib/scoring';
import { rulesConfig } from '../src/lib/rules';

await loadEnv();

const args = process.argv.slice(2);
const toIdx = args.indexOf('--to');
const to = (toIdx >= 0 ? args[toIdx + 1] : '').trim() || rulesConfig.sender.signatureEmail || 'thatscorb98@gmail.com';

// A lead address is never a test target.
const leadsFile = path.join(root, 'public', 'data', 'leads.json');
const leadAddresses = new Set<string>();
try {
  const raw = JSON.parse(await readFile(leadsFile, 'utf8')) as { leads?: { email?: string }[] } | { email?: string }[];
  const list = Array.isArray(raw) ? raw : raw.leads ?? [];
  for (const lead of list) if (lead.email) leadAddresses.add(String(lead.email).toLowerCase());
} catch {
  // No leads file: nothing to protect against.
}
if (leadAddresses.has(to.toLowerCase())) {
  console.error(`${to} is the address of a lead. A test message never goes to a lead. Nothing was sent.`);
  process.exit(1);
}

const cfg = mailConfig(emailConfig);
if (!cfg.available) {
  console.error('No sender is ready, so no test message went out. Missing:');
  for (const item of cfg.missing) console.error(`  - ${item}`);
  console.error('');
  console.error('Add the AgentMail key and inbox to the project secrets (AGENTMAIL_API_KEY, AGENTMAIL_INBOX_ID), then run this command again.');
  process.exit(1);
}

const now = new Date().toISOString();
const mail = {
  to,
  subject: 'Test message from Local Reach Workshop',
  text: [
    'Hello,',
    '',
    'This is a test of the sending path from Local Reach Workshop.',
    'No lead received this message. It was sent to the workshop owner only.',
    '',
    `Sender: ${fromHeader(cfg)}`,
    `Provider: ${cfg.provider}`,
    `Time: ${now}`,
    '',
    'If this message is in the inbox, email delivery works end to end.',
    '',
    'Corbin Sullivan',
    'Local Reach Workshop',
  ].join('\n'),
};

console.log(`Provider: ${cfg.provider} · from ${fromHeader(cfg)}`);
console.log(`To: ${mail.to}`);
console.log(`Subject: ${mail.subject}`);
console.log('');
console.log(mail.text);
console.log('\n---');

try {
  const result = await sendMail(mail, cfg);
  console.log(`Sent through ${result.provider}. Message id: ${result.id ?? 'not returned'}.`);
} catch (err) {
  console.error(`The sender refused the message: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
