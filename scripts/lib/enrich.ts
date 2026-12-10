// Plain-fetch page reader for enrichment. No headless browser, no paid API.
// The home page, then the contact and about pages the site links to. robots.txt
// is checked before a page is read.
import { rulesConfig } from '../../src/lib/rules';

const e = rulesConfig.enrichment;

export interface PageResult {
  url: string;
  finalUrl: string;
  status: number | null;
  ok: boolean;
  html: string;
  error?: string;
}

export function originOf(url: string): string {
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
}

export async function fetchText(url: string, timeoutMs = e.timeoutMs): Promise<PageResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'user-agent': 'LocalReachWorkshopBot/3.0 (+https://github.com/thatscorb98-create/local-reach-workshop; lead research)',
        accept: 'text/html,application/xhtml+xml,text/plain;q=0.8,*/*;q=0.5',
      },
    });
    const type = res.headers.get('content-type') ?? '';
    if (!type.includes('html') && !type.includes('text')) {
      return { url, finalUrl: res.url, status: res.status, ok: false, html: '', error: `not html (${type || 'no type'})` };
    }
    const html = (await res.text()).slice(0, 400_000);
    return { url, finalUrl: res.url, status: res.status, ok: res.ok, html };
  } catch (err) {
    return { url, finalUrl: url, status: null, ok: false, html: '', error: err instanceof Error ? err.message : String(err) };
  } finally {
    clearTimeout(timer);
  }
}

export function robotsAllows(robots: string, path: string): boolean {
  if (!robots) return true;
  const lines = robots.split('\n').map((l) => l.replace(/#.*$/, '').trim());
  const groups: { agents: string[]; rules: { allow: boolean; path: string }[] }[] = [];
  let current: { agents: string[]; rules: { allow: boolean; path: string }[] } | null = null;
  for (const line of lines) {
    const [rawKey, ...rest] = line.split(':');
    const key = rawKey.trim().toLowerCase();
    const val = rest.join(':').trim();
    if (key === 'user-agent') {
      if (!current || current.rules.length) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(val.toLowerCase());
    } else if ((key === 'allow' || key === 'disallow') && current) {
      current.rules.push({ allow: key === 'allow', path: val });
    }
  }
  const mine = groups.filter((g) => g.agents.includes('*'));
  if (!mine.length) return true;
  const pathOnly = path.split('?')[0];
  const rules = mine.flatMap((g) => g.rules).filter((r) => r.path);
  const rule = rules
    .filter((r) => pathOnly.startsWith(r.path))
    .sort((a, b) => b.path.length - a.path.length)[0];
  if (!rule) return true;
  return rule.allow;
}

export interface Extracted {
  url: string;
  emails: string[];
  phones: string[];
  address?: string;
  hours?: string;
  mobileViewport: boolean;
  https: boolean;
  contactForm: boolean;
  contactFormUrl?: string;
  contactFormFields: string[];
  socialUrl?: string;
  socialPlatform?: 'Facebook' | 'Instagram';
  copyrightYear?: number;
  oldCopyright: boolean;
}

function textOf(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

const PHONE_PATTERNS = [
  /(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/g,
  /\+44\s?\d{2,4}\s?\d{3,4}\s?\d{3,4}/g,
  /0\d{2,4}\s?\d{3,4}\s?\d{3,4}/g,
  /(?:\+?61[\s.-]?)?0?4\d{2}[\s.-]?\d{3}[\s.-]?\d{3}/g,
  /(?:\+?61[\s.-]?)?\(?0\d\)?[\s.-]?\d{4}[\s.-]?\d{4}/g,
  /(?:\+?64[\s.-]?)?0?\d{1,2}[\s.-]?\d{3,4}[\s.-]?\d{3,4}/g,
  /\+\d{7,15}/g,
];

function normalizeDigits(phone: string): string {
  const d = phone.replace(/\D/g, '');
  return d.length === 11 && d.startsWith('1') ? d.slice(1) : d;
}

function validEmail(email: string): boolean {
  const local = email.split('@')[0]?.toLowerCase() ?? '';
  if (e.ignoreEmailsLocal.includes(local)) return false;
  if (e.ignoreEmails.some((d) => email.toLowerCase().endsWith(`@${d}`))) return false;
  const domain = email.split('@')[1] ?? '';
  if (/\.(png|jpe?g|gif|svg|webp|css|js)$/i.test(domain)) return false;
  return /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(email);
}

// Decode Cloudflare's data-cfemail and plain "name [at] domain [dot] com" text,
// including the spoken form "name at domain dot com". This stays honest: the
// address must be printed on the business's own page.
function obfuscatedEmails(html: string, text: string): string[] {
  const out = new Set<string>();
  for (const m of html.matchAll(/data-cfemail=["']([0-9a-f]+)["']/gi)) {
    try {
      const key = parseInt(m[1].slice(0, 2), 16);
      let email = '';
      for (let i = 2; i < m[1].length; i += 2) email += String.fromCharCode(parseInt(m[1].slice(i, i + 2), 16) ^ key);
      if (/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(email)) out.add(email.toLowerCase());
    } catch {
      // Ignore a bad block.
    }
  }
  const pattern = /([a-z0-9._%+-]+)\s*(?:\[at\]|\(at\)|\{at\}|&#64;|&commat;|\bat\b)\s*([a-z0-9-]+(?:\.[a-z0-9-]+)*)\s*(?:\[dot\]|\(dot\)|\{dot\}|&#46;|\bdot\b)\s*([a-z]{2,})/gi;
  for (const m of text.matchAll(pattern)) out.add(`${m[1]}@${m[2]}.${m[3]}`.toLowerCase().replace(/\s+/g, ''));
  return [...out];
}

// An email field in schema.org data or any JSON-LD block on the page.
function jsonLdEmails(html: string): string[] {
  const out = new Set<string>();
  for (const m of html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    let data: unknown;
    try {
      data = JSON.parse(m[1]);
    } catch {
      continue;
    }
    const walk = (node: unknown) => {
      if (!node) return;
      if (Array.isArray(node)) {
        for (const item of node) walk(item);
        return;
      }
      if (typeof node !== 'object') return;
      for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
        if (key.toLowerCase() === 'email' && typeof value === 'string') {
          const email = value.replace(/^mailto:/i, '').trim().toLowerCase();
          if (/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(email)) out.add(email);
        } else {
          walk(value);
        }
      }
    };
    walk(data);
  }
  return [...out];
}

// The pages worth reading after the home page: the links whose text or href
// says contact, about, reach, email or info. Same site only, no duplicates, in
// the order they appear.
export function contactLinks(html: string, pageUrl: string): string[] {
  const origin = originOf(pageUrl);
  if (!origin) return [];
  const out: string[] = [];
  for (const m of html.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]{0,300}?)<\/a>/gi)) {
    const href = m[1].replace(/&amp;/g, '&').trim();
    const label = textOf(m[2]).slice(0, 80);
    if (!/contact|about|reach|email|info/i.test(`${label} ${href}`)) continue;
    if (/^(mailto:|tel:|javascript:|#)/i.test(href)) continue;
    try {
      const url = new URL(href, pageUrl);
      if (url.origin !== origin) continue;
      url.hash = '';
      const clean = url.toString().replace(/\/$/, '');
      if (clean === pageUrl.replace(/\/$/, '')) continue;
      if (!out.includes(clean)) out.push(clean);
    } catch {
      // Ignore a bad link.
    }
    if (out.length >= 4) break;
  }
  return out;
}

function socialLink(html: string, pageUrl: string): { url: string; platform: 'Facebook' | 'Instagram' } | null {
  for (const m of html.matchAll(/href=["']([^"']+)["']/gi)) {
    const raw = m[1].replace(/&amp;/g, '&');
    if (!/facebook\.com|instagram\.com/i.test(raw)) continue;
    if (/\/(sharer|share|intent|plugins|tr\?)/i.test(raw)) continue;
    try {
      const u = new URL(raw, pageUrl);
      if (u.hostname.includes('facebook.com')) return { url: `${u.origin}${u.pathname}`.replace(/\/$/, ''), platform: 'Facebook' };
      if (u.hostname.includes('instagram.com')) return { url: `${u.origin}${u.pathname}`.replace(/\/$/, ''), platform: 'Instagram' };
    } catch {
      // Ignore a bad link.
    }
  }
  return null;
}

function formFacts(html: string, pageUrl: string): { url?: string; fields: string[] } {
  for (const m of html.matchAll(/<form\b[^>]*>([\s\S]{0,20000}?)<\/form>/gi)) {
    const block = m[0];
    const inner = m[1] ?? '';
    const hasEmail = /type=["']email["']/i.test(inner);
    const hasMessage = /<textarea\b/i.test(inner);
    if (!hasEmail && !hasMessage) continue;
    const action = block.match(/action=["']([^"']*)["']/i)?.[1]?.trim();
    const fields = new Set<string>();
    for (const field of inner.matchAll(/<(?:input|textarea|select)\b[^>]*>/gi)) {
      const tag = field[0];
      if (/type=["'](?:hidden|submit|button|reset)["']/i.test(tag)) continue;
      const name = tag.match(/name=["']([^"']+)["']/i)?.[1] ?? tag.match(/id=["']([^"']+)["']/i)?.[1];
      if (name) fields.add(name.trim().slice(0, 40));
    }
    let url = pageUrl;
    try {
      url = new URL(action || pageUrl, pageUrl).toString();
    } catch {
      url = pageUrl;
    }
    return { url, fields: [...fields].slice(0, 12) };
  }
  return { fields: [] };
}

export function extractFacts(html: string, url: string, now = new Date()): Extracted {
  const text = textOf(html);
  // The order is the search order the owner asked for: a mailto: link first,
  // then an address printed as text (the footer is part of that text), then an
  // address written with a space or "at", then a schema.org or JSON-LD email.
  const emails = new Set<string>();
  for (const m of html.matchAll(/mailto:([^"'?>\s]+)/gi)) {
    const email = decodeURIComponent(m[1]).split('?')[0].toLowerCase();
    if (validEmail(email)) emails.add(email);
  }
  for (const m of text.matchAll(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi)) {
    const email = m[0].toLowerCase();
    if (validEmail(email)) emails.add(email);
  }
  for (const email of obfuscatedEmails(html, text)) {
    if (validEmail(email)) emails.add(email);
  }
  for (const email of jsonLdEmails(html)) {
    if (validEmail(email)) emails.add(email);
  }

  const phones = new Set<string>();
  for (const m of html.matchAll(/tel:([^"'?>\s]+)/gi)) {
    const raw = decodeURIComponent(m[1]).trim();
    const digits = normalizeDigits(raw);
    if (digits.length >= 7 && digits.length <= 15) phones.add(raw);
  }
  for (const re of PHONE_PATTERNS) {
    for (const m of text.matchAll(re)) {
      const digits = normalizeDigits(m[0]);
      if (digits.length >= 7 && digits.length <= 15) phones.add(m[0].trim());
    }
  }

  const address = text.match(/\b\d{1,5}\s+[A-Za-z0-9.'-]+(?:\s+[A-Za-z0-9.'-]+){0,5}\s+(?:Street|St\.?|Road|Rd\.?|Avenue|Ave\.?|Boulevard|Blvd\.?|Drive|Dr\.?|Lane|Ln\.?|Way|Court|Ct\.?|Place|Pl\.?|Highway|Hwy\.?|Terrace|Close|Crescent|Parade|Square)\b[^.!?]{0,60}/i);
  const hours = text.match(/\b(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?\s*[-–—to]{0,4}\s*(?:mon|tue|wed|thu|fri|sat|sun)?[a-z]*\.?,?\s*\d{1,2}(?::\d{2})?\s*(?:am|pm)[^.]{0,120}/i);
  const copyright = text.match(/(?:©|copyright|&copy;)\s*(?:19|20)\d{2}/gi) ?? [];
  const yearMatch = copyright
    .map((c) => Number(c.match(/((?:19|20)\d{2})/)?.[1]))
    .filter((n) => Number.isFinite(n)) as number[];
  const copyrightYear = yearMatch.length ? Math.max(...yearMatch) : undefined;

  const form = formFacts(html, url);
  const social = socialLink(html, url);
  return {
    url,
    emails: [...emails].slice(0, e.maxEmailsPerLead),
    phones: [...phones].slice(0, e.maxPhonesPerLead),
    ...(form.url ? { contactFormUrl: form.url } : {}),
    contactFormFields: form.fields,
    ...(social ? { socialUrl: social.url, socialPlatform: social.platform } : {}),
    address: address ? address[0].trim() : undefined,
    hours: hours ? hours[0].trim().slice(0, 180) : undefined,
    mobileViewport: /<meta[^>]+name=["']viewport["']/i.test(html),
    https: url.startsWith('https://') || /https:\/\//i.test(html.slice(0, 2000)),
    contactForm: /<form[\s\S]{0,3000}?(?:type=["']email["'][\s\S]{0,3000}?<textarea|<textarea[\s\S]{0,3000}?type=["']email["'])/i.test(html),
    copyrightYear,
    oldCopyright: copyrightYear !== undefined ? copyrightYear < now.getFullYear() - e.oldCopyrightYears : false,
  };
}
