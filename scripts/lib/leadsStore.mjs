// Lead and send-log storage.
// Supabase (service role) when SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY are set,
// otherwise data/leads.json plus data/send-log.jsonl. The leads file is private
// on purpose: real phone numbers and addresses must never sit in the public
// folder, so the site reads them through the local server, not as a download.
import { appendFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { readJson, root, value } from './env.mjs';
import { leadToRow, rowToLead } from './leadRows.mjs';

const logDir = path.join(root, 'data');
const logFile = path.join(logDir, 'send-log.jsonl');

export function supabaseReady() {
  return Boolean(value('SUPABASE_URL') && value('SUPABASE_SERVICE_ROLE_KEY'));
}

export function storageName() {
  return supabaseReady() ? 'supabase' : 'file';
}

async function leadsPath() {
  const cfg = await readJson('config/leads.json', {});
  return path.join(root, cfg.output ?? 'data/leads.json');
}

async function supabaseFetch(query, init = {}) {
  const base = value('SUPABASE_URL').replace(/\/$/, '');
  const key = value('SUPABASE_SERVICE_ROLE_KEY');
  const res = await fetch(`${base}/rest/v1/${query}`, {
    ...init,
    headers: {
      apikey: key,
      authorization: `Bearer ${key}`,
      'content-type': 'application/json',
      accept: 'application/json',
      ...(init.headers ?? {}),
    },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Supabase ${res.status}: ${body.slice(0, 300)}`);
  }
  return res;
}

export async function loadLeads() {
  if (supabaseReady()) {
    const res = await supabaseFetch('leads?select=*&order=fetched_at.desc&limit=1000');
    const rows = await res.json();
    return { leads: rows.filter((r) => r && r.business).map(rowToLead), storage: 'supabase', fetchedAt: undefined };
  }
  let file = { leads: [] };
  try {
    file = JSON.parse(await readFile(await leadsPath(), 'utf8'));
  } catch {
    // No local file yet: the site shows nothing rather than invented rows.
  }
  const leads = Array.isArray(file.leads) ? file.leads.filter((l) => l && l.id && l.business) : [];
  return { leads, storage: 'file', fetchedAt: file.fetchedAt ?? undefined };
}

export async function saveLeads(leads, fetchedAt = new Date().toISOString()) {
  if (supabaseReady()) {
    const rows = leads.map(leadToRow);
    // Upsert in chunks so a long list stays inside one request limit.
    for (let i = 0; i < rows.length; i += 200) {
      const chunk = rows.slice(i, i + 200);
      await supabaseFetch('leads?on_conflict=id', {
        method: 'POST',
        headers: { prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify(chunk),
      });
    }
    return;
  }
  const file = await leadsPath();
  await mkdir(path.dirname(file), { recursive: true });
  const payload = JSON.stringify({ fetchedAt, leads }, null, 2);
  const tmp = `${file}.tmp`;
  await writeFile(tmp, `${payload}\n`, 'utf8');
  await rename(tmp, file);
}

export async function saveLead(lead) {
  if (supabaseReady()) {
    await supabaseFetch('leads?on_conflict=id', {
      method: 'POST',
      headers: { prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify([leadToRow(lead)]),
    });
    return;
  }
  const file = await leadsPath();
  const data = await readJson(path.relative(root, file), { leads: [] });
  const leads = Array.isArray(data.leads) ? data.leads : [];
  const idx = leads.findIndex((l) => l.id === lead.id);
  if (idx >= 0) leads[idx] = lead;
  else leads.push(lead);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, `${JSON.stringify({ fetchedAt: data.fetchedAt ?? new Date().toISOString(), leads }, null, 2)}\n`, 'utf8');
}

// One row per attempt. The site never reads this file; it is the audit trail.
export async function logEmail(record) {
  const at = record.at ?? new Date().toISOString();
  const line = {
    at,
    date: at.slice(0, 10),
    leadId: record.leadId ?? '',
    business: record.business ?? '',
    to: record.to ?? '',
    kind: record.kind ?? 'first',
    subject: record.subject ?? '',
    provider: record.provider ?? '',
    providerId: record.providerId ?? '',
    ok: Boolean(record.ok),
    status: record.status ?? (record.ok ? 'sent' : 'held'),
    error: record.error ?? '',
    tokens: record.tokens ?? 0,
    costUsd: record.costUsd ?? 0,
    variant: record.variant ?? 0,
    offerId: record.offerId ?? '',
    subjectStyle: record.subjectStyle ?? '',
    openingStyle: record.openingStyle ?? '',
    category: record.category ?? '',
    country: record.country ?? '',
  };
  await mkdir(logDir, { recursive: true });
  await appendFile(logFile, `${JSON.stringify(line)}\n`, 'utf8');

  if (supabaseReady()) {
    await supabaseFetch('emails', {
      method: 'POST',
      headers: { prefer: 'return=minimal' },
      body: JSON.stringify([
        {
          lead_id: line.leadId || null,
          kind: line.kind,
          status: line.status,
          subject: line.subject,
          body: record.body ?? null,
          provider: line.provider || null,
          provider_id: line.providerId || null,
          error: line.error || null,
          sent_at: line.ok ? at : null,
          tokens: line.tokens,
          cost_cents: Math.round(line.costUsd * 100),
          offer_id: line.offerId || null,
          variant: line.variant,
          subject_style: line.subjectStyle || null,
          opening_style: line.openingStyle || null,
          category: line.category || null,
          country: line.country || null,
        },
      ]),
    }).catch((err) => {
      console.warn(`send log: Supabase row failed (${err.message}); the local log still has the record.`);
    });
  }
  return line;
}

export async function readSendLog() {
  try {
    const raw = await readFile(logFile, 'utf8');
    return raw
      .split('\n')
      .filter(Boolean)
      .map((l) => {
        try {
          return JSON.parse(l);
        } catch {
          return null;
        }
      })
      .filter(Boolean);
  } catch {
    return [];
  }
}
