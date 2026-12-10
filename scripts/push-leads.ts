#!/usr/bin/env node
// Copy the local leads file into lrw_leads in the owner's Supabase project, so
// the phone dashboard stays fresh after a find or enrich run. The upsert is by
// id, so a second run updates the same row instead of adding a twin.
//
// This script needs the service role key. It never uses the public key, and it
// never writes a lead into a file that git tracks.
//
//   npm run push:leads
//   npm run push:leads -- --dry-run
import { readFile } from 'node:fs/promises';
import { loadEnv, value } from './lib/env.mjs';
import { scoreLead } from '../src/lib/scoring';
import type { Lead } from '../src/lib/types';

await loadEnv();

const dryRun = process.argv.includes('--dry-run');
const url = (value('SUPABASE_URL') || '').replace(/\/$/, '');
const key = value('SUPABASE_SERVICE_ROLE_KEY');
const file = value('LEADS_FILE') || 'data/leads.json';

if (!url || !key) {
  console.error('Add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY to .env. Nothing was written.');
  process.exit(1);
}

// A service role token carries role "service_role". The public anon token does
// not, and this script must never run with it.
function roleOf(jwt: string): string {
  try {
    const payload = jwt.split('.')[1] ?? '';
    const json = JSON.parse(Buffer.from(payload.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
    return String(json.role ?? '');
  } catch {
    return '';
  }
}
if (roleOf(key) !== 'service_role') {
  console.error('SUPABASE_SERVICE_ROLE_KEY is not a service role key. Nothing was written.');
  process.exit(1);
}

const parsed = JSON.parse(await readFile(file, 'utf8')) as { leads?: Lead[] };
const leads = (parsed.leads ?? []).filter((lead) => lead && lead.id && lead.business);

const now = new Date().toISOString();
const rows = leads.map((lead) => {
  const result = scoreLead(lead);
  return {
    id: lead.id,
    business: lead.business,
    category: lead.category ?? null,
    neighborhood: lead.neighborhood ?? null,
    address: lead.address ?? null,
    phone: lead.phone ?? null,
    email: lead.email ?? null,
    website_url: lead.website?.url ?? null,
    website_status: lead.website?.status ?? 'unknown',
    score: result.score,
    reason: result.bestOffer.reason,
    status: lead.status ?? 'new',
    enriched: lead.enrichment ?? null,
    fetched_at: lead.fetchedAt ?? now,
    updated_at: now,
  };
});

console.log(`${rows.length} leads read from ${file}.`);
if (!rows.length) process.exit(0);
if (dryRun) {
  console.log('Dry run: nothing was written.');
  process.exit(0);
}

let saved = 0;
for (let i = 0; i < rows.length; i += 100) {
  const chunk = rows.slice(i, i + 100);
  const res = await fetch(`${url}/rest/v1/lrw_leads?on_conflict=id`, {
    method: 'POST',
    headers: {
      apikey: key,
      authorization: `Bearer ${key}`,
      'content-type': 'application/json',
      prefer: 'resolution=merge-duplicates,return=minimal',
    },
    body: JSON.stringify(chunk),
  });
  if (!res.ok) {
    console.error(`Supabase ${res.status}: ${(await res.text().catch(() => '')).slice(0, 200)}`);
    process.exit(1);
  }
  saved += chunk.length;
}
console.log(`Saved ${saved} leads to lrw_leads.`);
