#!/usr/bin/env node
// Weekly numbers. Reads the stored leads, the email send log and the manual
// send log, then writes reports/weekly.md and prints the same table.
//
//   npm run report
//   npm run report -- --days 30
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { loadEnv, root } from './lib/env.mjs';
import { loadLeads, readSendLog } from './lib/leadsStore.mjs';
import { buildWeeklyReport, type CustomerRow, type ManualSend } from '../src/lib/report';
import type { Lead } from '../src/lib/types';

await loadEnv();

const args = process.argv.slice(2);
const daysIdx = args.indexOf('--days');
const days = daysIdx >= 0 ? Math.max(1, Number(args[daysIdx + 1]) || 7) : 7;

async function readJsonFile<T>(rel: string, fallback: T): Promise<T> {
  try {
    const raw = await readFile(path.join(root, rel), 'utf8');
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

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
const manual = [
  ...(await readJsonLines<ManualSend>('data/manual-sends.jsonl')),
  // The browser log holds the same shape; an export from the profile can be pasted here.
];
const customers = await readJsonFile<CustomerRow[]>('data/customers.json', []);

const report = buildWeeklyReport({
  leads: leads as Lead[],
  sends,
  manual,
  customers,
  days,
});

const outDir = path.join(root, 'reports');
await mkdir(outDir, { recursive: true });
await writeFile(path.join(outDir, 'weekly.md'), `${report.markdown}\n`, 'utf8');

console.log(`Weekly report — ${report.from} to ${report.to} (${report.days} days)`);
console.log(`Storage: ${storage} · ${leads.length} leads · ${sends.length} email log rows · ${manual.length} manual sends · ${customers.length} customers\n`);
for (const [label, value] of report.markdown
  .split('\n')
  .filter((line) => line.startsWith('| ') && !line.startsWith('| ---') && !line.startsWith('| Metric'))
  .map((line) => line.split('|').slice(1, 3).map((s) => s.trim()) as [string, string])) {
  console.log(`  ${label.padEnd(30)} ${value}`);
}
console.log(`\nWritten to reports/weekly.md.`);
