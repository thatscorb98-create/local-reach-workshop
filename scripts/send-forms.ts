#!/usr/bin/env node
// Form channel. Fills the contact form a business already has and submits it.
//
//   npm run send:forms              dry run: prepare and print, send nothing
//   npm run send:forms -- --send    submit, at most 5 a day, 3 minutes apart
//
// A form message is the same draft the email gate allows. Every attempt is
// logged with the page, what it returned and the result. A page with no form,
// a form that cannot be filled, or a submit with no success signal is marked
// and not retried that day. Only a success page counts as sent.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { loadEnv, root } from './lib/env.mjs';
import { loadLeads, saveLead } from './lib/leadsStore.mjs';
import { fetchText } from './lib/enrich';
import { emailConfig, scoreLead, scoringConfig } from '../src/lib/scoring';
import { buildDraft, checkEmail } from '../src/lib/emails';
import { recentUses } from '../src/lib/variety';
import {
  formConfig,
  formHold,
  fillForm,
  findForm,
  humanCheck,
  formSubject,
  formTally,
  judgeSubmit,
  messageWords,
  senderEmail,
  senderName,
  type FormAttempt,
} from '../src/lib/forms';
import type { Lead } from '../src/lib/types';

await loadEnv();

const send = process.argv.includes('--send');
const onlyIdx = process.argv.indexOf('--only');
const only = onlyIdx >= 0 ? (process.argv[onlyIdx + 1] ?? '').toLowerCase() : '';
const limitIdx = process.argv.indexOf('--limit');
const limit = limitIdx >= 0 ? Number(process.argv[limitIdx + 1]) : 3;
const logFile = path.join(root, 'public', 'data', 'form-log.json');
const now = new Date();
const today = now.toISOString().slice(0, 10);

async function loadLog(): Promise<FormAttempt[]> {
  try {
    const raw = JSON.parse(await readFile(logFile, 'utf8'));
    return Array.isArray(raw) ? (raw as FormAttempt[]) : [];
  } catch {
    return [];
  }
}

async function saveLog(attempts: FormAttempt[]) {
  await mkdir(path.dirname(logFile), { recursive: true });
  await writeFile(logFile, `${JSON.stringify(attempts, null, 2)}\n`, 'utf8');
}

function candidates(lead: Lead): string[] {
  const base = lead.contactFormUrl ?? lead.website?.url ?? '';
  if (!base) return [];
  const out = [base];
  try {
    const url = new URL(base);
    const dir = url.pathname.replace(/[^/]*$/, '');
    for (const p of ['contact', 'contact-us', 'contact.html', 'about']) out.push(`${url.origin}${dir}${p}`);
    out.push(`${url.origin}/contact`, `${url.origin}/contact-us`);
  } catch {
    return [];
  }
  return [...new Set(out)].slice(0, formConfig.maxPages);
}

const { leads } = await loadLeads();
const attempts = await loadLog();
const formLeads = (leads as Lead[])
  .filter((l) => l.contactForm && (l.contactFormUrl || l.website?.url))
  .filter((l) => !only || l.business.toLowerCase().includes(only))
  .sort((a, b) => scoreLead(b).score - scoreLead(a).score);

console.log(`Form channel: ${send ? 'SEND' : 'dry run'}. Kill switch: ${formConfig.enabled ? 'off' : 'ON, all form sends stopped'}.`);
console.log(`Daily cap ${formConfig.dailyCap}, gap ${formConfig.minGapMinutes} min, one per business. Form leads in the file: ${formLeads.length}.`);

interface Prepared {
  lead: Lead;
  page: string;
  status: number | null;
  action: string;
  fields: string[];
  message: string;
  subject: string;
  values: Record<string, string>;
}

const prepared: Prepared[] = [];
const marked: FormAttempt[] = [];
const recent = recentUses(leads as Lead[]);
let pagesRead = 0;
let formsFound = 0;

for (const lead of formLeads) {
  if (prepared.length >= limit) break;
  const hold = formHold(lead, attempts, today, now);
  if (hold) {
    console.log(`  held: ${lead.business} — ${hold}`);
    continue;
  }
  const offer = scoreLead(lead).bestOffer;
  const draft = buildDraft(lead, offer, emailConfig, 0, scoringConfig.thresholds.manyUnanswered, recent);
  if (!draft) continue;
  const check = checkEmail(draft, lead, offer, emailConfig);
  if (!check.ok) {
    console.log(`  held: ${lead.business} — ${check.failures[0]}`);
    continue;
  }
  if (messageWords(draft.body) > formConfig.maxWords) {
    console.log(`  held: ${lead.business} — over ${formConfig.maxWords} words`);
    continue;
  }
  let found: Prepared | null = null;
  for (const url of candidates(lead)) {
    pagesRead++;
    const page = await fetchText(url, 8000);
    if (page.status === null) {
      console.log(`  ${lead.business}: ${url} — no answer (${page.error ?? 'timeout'})`);
      continue;
    }
    if (!page.ok) {
      console.log(`  ${lead.business}: ${url} — HTTP ${page.status}, page not read`);
      continue;
    }
    const form = findForm(page.html);
    if (!form) continue;
    const check = humanCheck(form);
    if (check) {
      console.log(`  ${lead.business}: ${url} — skipped, ${check}`);
      marked.push({ leadId: lead.id, business: lead.business, at: now.toISOString(), url: page.finalUrl, action: form.action, pageStatus: page.status, result: 'blocked', note: check });
      break;
    }
    formsFound++;
    const values = fillForm(form, {
      name: senderName(),
      email: senderEmail(),
      message: draft.body,
      subject: formSubject(lead),
    });
    // A form action can be relative (/contact) or carry a fragment
    // (#wpcf7-f5-o1). Resolve it against the page so the post has a real URL.
    let actionUrl = page.finalUrl;
    try {
      actionUrl = new URL(form.action || page.finalUrl, page.finalUrl).toString();
      actionUrl = actionUrl.split('#')[0];
    } catch {
      actionUrl = page.finalUrl;
    }
    found = {
      lead,
      page,
      status: page.status,
      action: actionUrl,
      fields: form.fields.map((f) => `${f.name}${f.required ? '*' : ''}`),
      message: draft.body,
      subject: draft.subject,
      values,
    };
    break;
  }
  if (!found) {
    if (!marked.some((m) => m.leadId === lead.id)) {
      marked.push({ leadId: lead.id, business: lead.business, at: now.toISOString(), url: candidates(lead)[0] ?? '', action: '', pageStatus: null, result: 'no-form', note: 'No form found on the pages read' });
    }
    continue;
  }
  prepared.push(found);
}

console.log(`\nForms found: ${formsFound} (pages read: ${pagesRead}, no form: ${marked.length}).`);

prepared.forEach((p, i) => {
  console.log(`\n--- ${i + 1}. ${p.lead.business} ---`);
  console.log(`Page: ${p.page.finalUrl} (HTTP ${p.status})`);
  console.log(`Form action: ${p.action}`);
  console.log(`Fields: ${p.fields.join(', ')}`);
  console.log(`Name: ${p.values['name'] ?? p.values['your-name'] ?? senderName()} | Email: ${senderEmail()} | Subject: ${p.subject}`);
  console.log('Message:');
  console.log(p.message);
});

if (!send) {
  console.log('\nDry run: nothing was submitted. Add --send to submit, at most 5 a day, 3 minutes apart.');
  process.exit(0);
}

// The real path. One submit, then a wait, so two never land inside 3 minutes.
let sent = 0;
for (const p of prepared) {
  const hold = formHold(p.lead, [...attempts, ...marked], today, new Date());
  if (hold) {
    console.log(`  held: ${p.lead.business} — ${hold}`);
    continue;
  }
  const body = new URLSearchParams(p.values).toString();
  let result: FormAttempt['result'] = 'unknown';
  let note = '';
  let pageStatus: number | null = null;
  try {
    const res = await fetch(p.action, {
      method: 'POST',
      redirect: 'follow',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'accept-language': 'en-US,en;q=0.9',
        // A form post from a page carries the page as its referer. Some servers
        // answer 405 or reject the post without it.
        referer: p.page.finalUrl,
        origin: new URL(p.page.finalUrl).origin,
        'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      },
      body,
      signal: AbortSignal.timeout(formConfig.timeoutMs),
    });
    pageStatus = res.status;
    const html = await res.text();
    // The verdict comes from evidence after the submit, never from a 200 alone.
    const verdict = judgeSubmit(
      { url: p.page.finalUrl, html: p.page.html },
      { url: res.url, status: res.status, html },
    );
    if (verdict.proven) {
      result = 'sent';
      note = `Rule ${verdict.rule}: ${verdict.note}`;
    } else if (res.status >= 400) {
      result = 'submit-failed';
      note = `The submit returned HTTP ${res.status}.`;
    } else {
      result = 'unknown';
      note = `Rule ${verdict.rule}: ${verdict.note}`;
    }
  } catch (err) {
    result = 'submit-failed';
    note = err instanceof Error ? err.message : String(err);
  }
  const attempt: FormAttempt = { leadId: p.lead.id, business: p.lead.business, at: new Date().toISOString(), url: p.page.finalUrl, action: p.action, pageStatus, result, note };
  attempts.push(attempt);
  await saveLog(attempts);
  if (result === 'sent') {
    sent++;
    // Only a proven submit counts as contact. An unknown one stays unknown.
    try {
      const at = new Date().toISOString();
      await saveLead({ ...p.lead, status: 'contacted', contactedAt: p.lead.contactedAt ?? at, lastSentAt: at });
    } catch (err) {
      console.warn(`  could not record contact for ${p.lead.business}: ${err instanceof Error ? err.message : err}`);
    }
  }
  console.log(`  ${p.lead.business}: ${result} (page ${pageStatus ?? 'no answer'}) — ${note}`);
  if (sent < prepared.length) await new Promise((r) => setTimeout(r, formConfig.minGapMinutes * 60_000));
}

for (const m of marked) attempts.push(m);
await saveLog(attempts);
const tally = formTally(attempts, today);
console.log(`\nProven form contacts today: ${tally.proven}. Unknown (not counted): ${tally.unknown}. Failed: ${tally.failed}. Blocked: ${tally.blocked}. No form: ${tally.noForm}.`);
console.log(`Sent ${sent} form messages this run. Log: public/data/form-log.json.`);
