#!/usr/bin/env node
// Local sender + static server.
//
// The deployed site at freebuff.site is a static build: it has no process to
// hold an API key, so the browser cannot send mail there. This script serves
// the same build on your computer and adds two small routes:
//   GET  /api/sender-status
//   POST /api/send
// The key stays in .env and never reaches the page.
import { createServer } from 'node:http';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { readFile, stat, appendFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// ---- tiny .env reader (no dependency) ----
const envPath = path.join(root, '.env');
if (existsSync(envPath)) {
  const raw = await readFile(envPath, 'utf8');
  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq < 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    if (key && process.env[key] === undefined) process.env[key] = value;
  }
}

const emailCfg = JSON.parse(await readFile(path.join(root, 'config', 'email.json'), 'utf8'));
const distDir = path.join(root, 'dist');
const logDir = path.join(root, 'data');
const logFile = path.join(logDir, 'send-log.jsonl');
const cap = emailCfg.daily.emailCap;

const resendKey = (process.env.RESEND_API_KEY ?? '').trim();
const smtpHost = (process.env.SMTP_HOST ?? '').trim();
const provider = resendKey ? 'resend' : smtpHost ? 'smtp' : null;
const fromName = process.env.MAIL_FROM_NAME || emailCfg.sender.name;
const fromEmail = process.env.MAIL_FROM_EMAIL || (provider === 'resend' ? 'onboarding@resend.dev' : emailCfg.sender.email);
const replyTo = process.env.MAIL_REPLY_TO || emailCfg.sender.email;
const missing = [];
if (!provider) missing.push('RESEND_API_KEY (or SMTP_HOST with SMTP_USER and SMTP_PASS)');
if (!process.env.MAIL_FROM_EMAIL) missing.push('MAIL_FROM_EMAIL (a verified sender address)');

const status = {
  available: Boolean(provider),
  provider,
  from: `${fromName} <${fromEmail}>`,
  replyTo,
  dailyCap: cap,
  missing,
  note:
    provider === 'resend' && !process.env.MAIL_FROM_EMAIL
      ? 'Resend test mode only sends from onboarding@resend.dev to your own address. Verify a domain and set MAIL_FROM_EMAIL to send to clients.'
      : undefined,
};

// The full check runs in the app. This is an independent guard for the rules
// this process can see, so a bad payload cannot slip through the API.
function guard(mail) {
  const failures = [];
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail.to ?? '')) failures.push('Bad recipient address.');
  if (!mail.subject || typeof mail.subject !== 'string') failures.push('Missing subject.');
  if (typeof mail.text !== 'string' || !mail.text.trim()) failures.push('Missing body.');
  if (failures.length) return failures;
  const text = mail.text;
  if (!text.includes(emailCfg.optOut)) failures.push('Missing the exact opt-out line.');
  const sig = `${emailCfg.sender.name}\n${emailCfg.sender.business}\n${emailCfg.sender.email}`;
  if (!text.includes(sig)) failures.push('Missing the exact sender signature.');
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  if (words >= emailCfg.checks.maxWords) failures.push(`Body is ${words} words (limit under ${emailCfg.checks.maxWords}).`);
  const lower = `${mail.subject}\n${text}`.toLowerCase();
  const hits = emailCfg.checks.bannedWords.filter((w) => lower.includes(w.toLowerCase()));
  if (hits.length) failures.push(`Banned words: ${hits.join(', ')}.`);
  if (mail.subject.length > emailCfg.checks.subjectMaxLength) failures.push('Subject too long.');
  if (mail.subject === mail.subject.toUpperCase() && /[A-Za-z]/.test(mail.subject)) failures.push('Subject is all caps.');
  const bangs = (mail.subject.match(/!/g) ?? []).length + (text.match(/!/g) ?? []).length;
  if (bangs > emailCfg.checks.maxExclamation) failures.push('Too many exclamation marks.');
  if ((text.match(/\?/g) ?? []).length !== 1) failures.push('Needs exactly one clear ask.');
  return failures;
}

async function readLog() {
  try {
    const raw = await readFile(logFile, 'utf8');
    return raw
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        try {
          return JSON.parse(line);
        } catch {
          return null;
        }
      })
      .filter(Boolean);
  } catch {
    return [];
  }
}

async function logSend(record) {
  await mkdir(logDir, { recursive: true });
  await appendFile(logFile, `${JSON.stringify(record)}\n`);
}

let lastSentAt = 0;

async function sendWithResend(mail) {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${resendKey}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      from: `${fromName} <${fromEmail}>`,
      to: [mail.to],
      subject: mail.subject,
      text: mail.text,
      reply_to: replyTo,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || `Resend returned ${res.status}`);
  return { id: data.id, provider: 'resend' };
}

async function sendWithSmtp(mail) {
  const nodemailer = (await import('nodemailer')).default;
  const port = Number(process.env.SMTP_PORT || 587);
  const transport = nodemailer.createTransport({
    host: smtpHost,
    port,
    secure: port === 465,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
  });
  const info = await transport.sendMail({
    from: `"${fromName}" <${fromEmail}>`,
    to: mail.to,
    subject: mail.subject,
    text: mail.text,
    replyTo,
  });
  return { id: info.messageId, provider: 'smtp' };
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

  if (url.pathname === '/api/sender-status' && req.method === 'GET') {
    const log = await readLog();
    const today = new Date().toISOString().slice(0, 10);
    const sentToday = log.filter((r) => r.ok && r.date === today).length;
    return json(res, 200, { ...status, sentToday });
  }

  if (url.pathname === '/api/send' && req.method === 'POST') {
    if (!provider) return json(res, 503, { ok: false, error: 'No sending key. Add RESEND_API_KEY to .env and restart.' });
    let mail;
    try {
      mail = await readBody(req);
    } catch (err) {
      return json(res, 400, { ok: false, error: err instanceof Error ? err.message : 'Bad JSON' });
    }
    const failures = guard(mail);
    if (failures.length) {
      await logSend({ date: new Date().toISOString().slice(0, 10), at: new Date().toISOString(), leadId: mail.leadId ?? '', to: mail.to ?? '', ok: false, error: failures.join(' ') });
      return json(res, 422, { ok: false, error: `Held by the sender check: ${failures.join(' ')}` });
    }
    const log = await readLog();
    const today = new Date().toISOString().slice(0, 10);
    const sentToday = log.filter((r) => r.ok && r.date === today);
    if (sentToday.length >= cap) return json(res, 429, { ok: false, error: `Daily limit reached (${cap}). Nothing else will send today.` });
    if (sentToday.some((r) => r.to.toLowerCase() === mail.to.toLowerCase())) {
      return json(res, 409, { ok: false, error: 'This address already got an email today.' });
    }
    if (Date.now() - lastSentAt < 5000) return json(res, 429, { ok: false, error: 'Slow down: at least 5 seconds between sends.' });

    try {
      const result = provider === 'resend' ? await sendWithResend(mail) : await sendWithSmtp(mail);
      lastSentAt = Date.now();
      await logSend({ date: today, at: new Date().toISOString(), leadId: mail.leadId ?? '', to: mail.to, subject: mail.subject, provider: result.provider, id: result.id, ok: true });
      return json(res, 200, { ok: true, id: result.id, provider: result.provider });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Send failed';
      await logSend({ date: today, at: new Date().toISOString(), leadId: mail.leadId ?? '', to: mail.to, subject: mail.subject, provider, ok: false, error: message });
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
  console.log(`  sender:   ${provider ?? 'off — no key'}`);
  console.log(`  from:     ${status.from}`);
  console.log(`  log:      ${path.relative(root, logFile)}`);
  if (!provider) {
    console.log(`\n  Add RESEND_API_KEY to .env, then restart. Sending stays disabled until then.\n`);
  } else {
    console.log(`\n  Open the site, go to Emails, and press Send today's batch.\n`);
  }
});
