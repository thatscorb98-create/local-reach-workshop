#!/usr/bin/env node
// Nightly summary: what went out today, by channel, and what came back.
// The same numbers as the report, for one day. It sends nothing.
//
//   npm run summary
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { loadEnv, root } from './lib/env.mjs';
import { loadLeads, readSendLog } from './lib/leadsStore.mjs';
import { buildWeeklyReport, type ManualSend } from '../src/lib/report';
import type { Lead } from '../src/lib/types';

await loadEnv();

async function readJsonLines<T>(rel: string): Promise<T[]> {
  try {
    const raw = await readFile(path.join(root, rel), 'utf8');
    return raw
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        try {
          return JSON.parse(line) as T;
        } catch {
          return null;
        }
      })
      .filter((row): row is T => row !== null);
  } catch {
    return [];
  }
}

const { leads, storage } = await loadLeads();
const sends = await readSendLog();
const manual = await readJsonLines<ManualSend>('data/manual-sends.jsonl');
const today = new Date().toISOString().slice(0, 10);

const report = buildWeeklyReport({ leads: leads as Lead[], sends, manual, days: 1 });
const c = report.counts;

console.log(`Nightly summary — ${today}`);
console.log(`Storage: ${storage}`);
const row = (label: string, value: number | string) => console.log(`  ${label.padEnd(24)} ${value}`);
row('Sent by email', c.sent.email);
row('Sent by form (hand)', c.sent.form);
row('Sent by social (hand)', c.sent.social);
row('Calls made', c.sent.call);
row('Replies', c.replies);
row('Replies asking a call', c.callsAsked);
row('Dollars quoted', `$${c.dollarsQuoted.toLocaleString('en-US')}`);

const asking = (leads as Lead[]).filter((l) => (l.replies ?? []).some((r) => r.asksCall && r.at.slice(0, 10) >= today));
if (asking.length) {
  console.log('\nReply drafts waiting for you (send them yourself):');
  for (const lead of asking) {
    const reply = [...(lead.replies ?? [])].reverse().find((r) => r.asksCall);
    console.log(`  - ${lead.business} <${reply?.from ?? 'unknown'}> · ${reply?.at.slice(0, 10) ?? ''}`);
  }
}
console.log('\nNothing was sent. Replies are drafted in Corbin\'s voice for him to send.');
