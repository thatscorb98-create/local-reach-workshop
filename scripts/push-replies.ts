#!/usr/bin/env node
// Copy the replies already saved on the local leads into the replies table, so
// the phone page can show them. Run it once, and again after a big inbox sync.
// A row keeps a stable id per lead and reply time, so a second run updates the
// same row instead of adding a twin.
//
//   npm run push:replies
//   npm run push:replies -- --dry-run
import { createHash } from 'node:crypto';
import { loadEnv, value } from './lib/env.mjs';
import { loadLeads } from './lib/leadsStore.mjs';
import { scoreLead } from '../src/lib/scoring';
import { classifyReply } from '../src/lib/replies';
import { draftAnswer } from '../src/lib/dash/replyDraft';
import type { Lead } from '../src/lib/types';

await loadEnv();

const dryRun = process.argv.includes('--dry-run');
const url = (value('SUPABASE_URL') || '').replace(/\/$/, '');
const key = value('SUPABASE_SERVICE_ROLE_KEY');
if (!url || !key) {
  console.error('Add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY to .env. Nothing was written.');
  process.exit(1);
}

function rowId(leadId: string, at: string): string {
  const h = createHash('sha1').update(`${leadId}|${at}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-b${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

const { leads } = await loadLeads();
const rows = (leads as Lead[]).flatMap((lead) =>
  (lead.replies ?? []).map((reply) => {
    const { offer } = scoreLead(lead);
    const flags = classifyReply(reply.text);
    return {
      id: rowId(lead.id, reply.at),
      lead_id: lead.id,
      sender: reply.from,
      subject: reply.subject,
      preview: String(reply.text ?? '').replace(/\s+/g, ' ').slice(0, 400),
      draft: draftAnswer({
        business: lead.business,
        text: reply.text,
        offer,
        priceLabel: offer.priceLabel,
        asksPrice: flags.asksPrice,
        asksCall: flags.asksCall,
      }),
      at: reply.at,
      handled: Boolean(reply.answeredAt),
    };
  }),
);

console.log(`${rows.length} repl${rows.length === 1 ? 'y' : 'ies'} from ${leads.length} leads.`);
if (!rows.length) process.exit(0);
if (dryRun) {
  console.log('Dry run: nothing was written.');
  process.exit(0);
}

for (let i = 0; i < rows.length; i += 100) {
  const chunk = rows.slice(i, i + 100);
  const res = await fetch(`${url}/rest/v1/lrw_replies?on_conflict=id`, {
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
}
console.log(`Saved ${rows.length} replies to the replies table.`);
