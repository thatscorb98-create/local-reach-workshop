#!/usr/bin/env node
// Local sender + static server.
//
// The deployed static site has no process to hold a key, so sending happens on
// your computer (or on the cron host): this script serves the build and adds
//   GET  /api/leads
//   GET  /api/sender-status
//   POST /api/send
// AgentMail is the default sender, then Resend, then SMTP. Keys stay in .env.
import { createServer } from 'node:http';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { root, loadEnv, value } from './lib/env.mjs';
import { mailConfig, sendMail, fromHeader } from './lib/mailer.mjs';
import { loadLeads, saveLead, logEmail, readSendLog } from './lib/leadsStore.mjs';

await loadEnv();

const emailCfg = JSON.parse(await readFile(path.join(root, 'config', 'email.json'), 'utf8'));
const distDir = path.join(root, 'dist');
const cap = emailCfg.daily.emailCap;
const mail = mailConfig(emailCfg);

const status = {
  available: mail.available,
  provider: mail.provider,
  from: mail.available ? fromHeader(mail) : null,
  replyTo: mail.replyTo,
  dailyCap: cap,
  missing: mail.missing,
  note:
    mail.provider === 'resend' && !value('MAIL_FROM_EMAIL')
      ? 'Resend test mode only sends from onboarding@resend.dev to your own address. Verify a domain and set MAIL_FROM_EMAIL to send to clients.'
      : mail.provider === 'agentmail'
        ? `AgentMail sends from the inbox ${mail.inbox}.`
        : undefined,
};

// Independent guard for the rules this process can see. The full per-lead
// check runs in the app and in scripts/run-batch.ts; this is the second lock.
function guard(payload) {
  const failures = [];
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(payload.to ?? '')) failures.push('Bad recipient address.');
  if (!payload.subject || typeof payload.subject !== 'string') failures.push('Missing subject.');
  if (typeof payload.text !== 'string' || !payload.text.trim()) failures.push('Missing body.');
  if (failures.length) return failures;
  const text = payload.text;
  if (!text.includes(emailCfg.optOut)) failures.push('Missing the exact opt-out line.');
  const sig = `${emailCfg.sender.name}\n${emailCfg.sender.business}\n${emailCfg.sender.email}`;
  if (!text.includes(sig)) failures.push('Missing the exact sender signature.');
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  if (words >= emailCfg.checks.maxWords) failures.push(`Body is ${words} words (limit under ${emailCfg.checks.maxWords}).`);
  const lower = `${payload.subject}\n${text}`.toLowerCase();
  const hits = emailCfg.checks.bannedWords.filter((w) => lower.includes(w.toLowerCase()));
  if (hits.length) failures.push(`Banned words: ${hits.join(', ')}.`);
  if (payload.subject.length > emailCfg.checks.subjectMaxLength) failures.push('Subject too long.');
  if (payload.subject === payload.subject.toUpperCase() && /[A-Za-z]/.test(payload.subject)) failures.push('Subject is all caps.');
  const bangs = (payload.subject.match(/!/g) ?? []).length + (text.match(/!/g) ?? []).length;
  if (bangs > emailCfg.checks.maxExclamation) failures.push('Too many exclamation marks.');
  if ((text.match(/\?/g) ?? []).length !== 1) failures.push('Needs exactly one clear ask.');
  return failures;
}

let lastSentAt = 0;

async function persistContacted(leadId) {
  if (!leadId) return;
  try {
    const { leads } = await loadLeads();
    const lead = leads.find((l) => l.id === leadId);
    if (!lead) return;
    const at = new Date().toISOString();
    await saveLead({ ...lead, status: 'contacted', contactedAt: lead.contactedAt ?? at, lastSentAt: at });
  } catch (err) {
    console.warn(`Could not record contact for ${leadId}: ${err instanceof Error ? err.message : err}`);
  }
}

const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.map': 'application/json',
};

function json(res, code, body) {
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 200_000) throw new Error('Body too large');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');

  // The real leads are private. The page asks this local server, so no phone
  // number or address sits in a file the public site serves.
  if (url.pathname === '/api/leads' && req.method === 'GET') {
    try {
      const { leads, storage, fetchedAt } = await loadLeads();
      return json(res, 200, { leads, storage, fetchedAt: fetchedAt ?? null });
    } catch (err) {
      return json(res, 500, { leads: [], error: err instanceof Error ? err.message : 'leads failed' });
    }
  }

  if (url.pathname === '/api/sender-status' && req.method === 'GET') {
    const log = await readSendLog();
    const today = new Date().toISOString().slice(0, 10);
    const sentToday = log.filter((r) => r.ok && r.date === today).length;
    return json(res, 200, { ...status, sentToday });
  }

  if (url.pathname === '/api/send' && req.method === 'POST') {
    if (!mail.available) {
      return json(res, 503, { ok: false, error: `No sending key. Missing: ${mail.missing.join(', ')}.` });
    }
    let payload;
    try {
      payload = await readBody(req);
    } catch (err) {
      return json(res, 400, { ok: false, error: err instanceof Error ? err.message : 'Bad JSON' });
    }
    const failures = guard(payload);
    if (failures.length) {
      await logEmail({
        leadId: payload.leadId ?? '',
        to: payload.to ?? '',
        subject: payload.subject ?? '',
        provider: mail.provider,
        ok: false,
        status: 'held',
        error: failures.join(' '),
        body: payload.text ?? '',
      });
      return json(res, 422, { ok: false, error: `Held by the sender check: ${failures.join(' ')}` });
    }
    const log = await readSendLog();
    const today = new Date().toISOString().slice(0, 10);
    const sentToday = log.filter((r) => r.ok && r.date === today);
    if (sentToday.length >= cap) return json(res, 429, { ok: false, error: `Daily limit reached (${cap}). Nothing else will send today.` });
    if (sentToday.some((r) => String(r.to).toLowerCase() === payload.to.toLowerCase())) {
      return json(res, 409, { ok: false, error: 'This address already got an email today.' });
    }
    if (Date.now() - lastSentAt < 5000) return json(res, 429, { ok: false, error: 'Slow down: at least 5 seconds between sends.' });

    try {
      const result = await sendMail({ to: payload.to, subject: payload.subject, text: payload.text }, mail);
      lastSentAt = Date.now();
      await logEmail({
        leadId: payload.leadId ?? '',
        to: payload.to,
        subject: payload.subject,
        provider: result.provider,
        providerId: result.id,
        ok: true,
        status: 'sent',
        body: payload.text,
      });
      await persistContacted(payload.leadId);
      return json(res, 200, { ok: true, id: result.id, provider: result.provider });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Send failed';
      await logEmail({
        leadId: payload.leadId ?? '',
        to: payload.to,
        subject: payload.subject,
        provider: mail.provider,
        ok: false,
        status: 'held',
        error: message,
        body: payload.text,
      });
      return json(res, 502, { ok: false, error: message });
    }
  }

  if (url.pathname.startsWith('/api/')) return json(res, 404, { ok: false, error: 'Unknown route' });

  if (!existsSync(distDir)) {
    res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
    return res.end('No build found. Run "npm run build" first, or use "npm run send".');
  }

  const requested = decodeURIComponent(url.pathname);
  let filePath = path.normalize(path.join(distDir, requested));
  if (!filePath.startsWith(distDir)) filePath = path.join(distDir, 'index.html');
  try {
    const info = await stat(filePath);
    if (info.isDirectory()) filePath = path.join(filePath, 'index.html');
  } catch {
    if (!path.extname(requested)) filePath = path.join(distDir, 'index.html');
  }

  try {
    const body = await readFile(filePath);
    res.writeHead(200, {
      'content-type': contentTypes[path.extname(filePath)] ?? 'application/octet-stream',
      'cache-control': 'no-cache',
    });
    res.end(body);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  }
});

const port = Number(process.env.PORT || 4173);
const host = process.env.HOST || '127.0.0.1';
server.listen(port, host, () => {
  console.log(`\nLocal Reach Workshop`);
  console.log(`  site:     http://${host}:${port}`);
  console.log(`  sender:   ${mail.provider ?? 'off — no key'}`);
  console.log(`  from:     ${status.from ?? 'not set'}`);
  console.log(`  log:      data/send-log.jsonl`);
  if (!mail.available) {
    console.log(`\n  Missing: ${mail.missing.join(', ')}`);
    console.log(`  Add the keys to .env, then restart. Sending stays disabled until then.\n`);
  } else {
    console.log(`\n  Open the site, go to Emails, and press Send today's batch.\n`);
  }
});
