// Search provider layer. One provider at a time, in the order set in
// config/rules.json: ddg (no key), tavily (only with a key), bing (no key).
// The layer is deliberately conservative: one request at a time, a 1.5 to 2
// second gap, a normal browser User-Agent, three tries with backoff, and a hard
// stop for a provider that blocks us. If every provider fails the caller is
// told, so it can stop before it changes any lead.
import { rulesConfig } from '../../src/lib/rules';
import type { SearchConfig, SearchProvider } from '../../src/lib/rules';
import { value } from './env.mjs';

export interface SearchResult {
  title: string;
  url: string;
  content: string;
}

export interface ProviderAttempt {
  provider: SearchProvider;
  count: number;
  blocked: boolean;
  skipped: boolean;
  error?: string;
}

export interface SearchOutcome {
  provider: SearchProvider | null;
  results: SearchResult[];
  attempts: ProviderAttempt[];
  allFailed: boolean;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// One request at a time across the whole run, with a gap between requests.
let gate: Promise<void> = Promise.resolve();
let lastRequestAt = 0;

async function serial<T>(cfg: SearchConfig, fn: () => Promise<T>): Promise<T> {
  let release = () => {};
  const previous = gate;
  gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await previous;
  const min = Math.max(0, cfg.delayMinMs);
  const max = Math.max(min, cfg.delayMaxMs);
  const gap = min + Math.floor(Math.random() * (max - min + 1));
  const wait = lastRequestAt ? gap - (Date.now() - lastRequestAt) : 0;
  if (wait > 0) await sleep(wait);
  try {
    return await fn();
  } finally {
    lastRequestAt = Date.now();
    release();
  }
}

interface Raw {
  status: number;
  body: string;
}

function get(url: string, cfg: SearchConfig, accept = 'text/html,application/xhtml+xml'): Promise<Raw> {
  return serial(cfg, async () => {
    const res = await fetch(url, {
      headers: {
        'user-agent': cfg.userAgent,
        accept,
        'accept-language': 'en-US,en;q=0.9',
      },
      signal: AbortSignal.timeout(cfg.timeoutMs),
      redirect: 'follow',
    });
    return { status: res.status, body: await res.text() };
  });
}

const ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&quot;': '"',
  '&#x27;': "'",
  '&#39;': "'",
  '&apos;': "'",
  '&lt;': '<',
  '&gt;': '>',
  '&nbsp;': ' ',
};

export function textOf(html: string): string {
  return String(html ?? '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(amp|quot|#x27|#39|apos|lt|gt|nbsp);/g, (m) => ENTITIES[m] ?? ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function attrHref(href: string): string {
  return String(href ?? '').replace(/&amp;/g, '&');
}

// DuckDuckGo wraps links in /l/?uddg=<encoded>. Unwrap to the real address.
export function realUrl(href: string, base = 'https://duckduckgo.com'): string {
  const clean = attrHref(href);
  const raw = clean.startsWith('//') ? `https:${clean}` : clean;
  try {
    const url = new URL(raw, base);
    const target = url.searchParams.get('uddg');
    if (target) return target;
    return url.href;
  } catch {
    return raw;
  }
}

// Bing wraps links in /ck/a?...&u=a1<base64url>. Decode to the real address.
export function realBingUrl(href: string): string {
  try {
    const clean = attrHref(href);
    const url = new URL(clean.startsWith('//') ? `https:${clean}` : clean, 'https://www.bing.com');
    const u = url.searchParams.get('u') ?? '';
    if (u.startsWith('a1')) {
      const b64 = u.slice(2).replace(/-/g, '+').replace(/_/g, '/');
      const decoded = Buffer.from(b64, 'base64').toString('utf8');
      if (/^https?:\/\//i.test(decoded)) return decoded;
    }
    return url.href;
  } catch {
    return href;
  }
}

export function parseDdg(html: string): SearchResult[] {
  const links: { url: string; title: string }[] = [];
  const anchor = /<a\b([^>]*class="[^"]*result__a[^"]*"[^>]*)>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = anchor.exec(html))) {
    const href = /href="([^"]+)"/i.exec(m[1])?.[1] ?? '';
    const title = textOf(m[2]);
    if (!href || !title) continue;
    links.push({ url: realUrl(href), title });
  }
  const snippets = [...html.matchAll(/class="result__snippet"[^>]*>([\s\S]*?)<\/a>/gi)].map((s) => textOf(s[1]));
  return links.map((link, i) => ({ ...link, content: snippets[i] ?? '' }));
}

export function parseDdgLite(html: string): SearchResult[] {
  const links: { url: string; title: string }[] = [];
  const anchor = /<a\b([^>]*class=['"]result-link['"][^>]*)>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = anchor.exec(html))) {
    const href = /href=['"]([^'"]+)['"]/i.exec(m[1])?.[1] ?? '';
    const title = textOf(m[2]);
    if (!href || !title) continue;
    links.push({ url: realUrl(href), title });
  }
  const snippets = [...html.matchAll(/class=['"]result-snippet['"][^>]*>([\s\S]*?)<\/td>/gi)].map((s) => textOf(s[1]));
  return links.map((link, i) => ({ ...link, content: snippets[i] ?? '' }));
}

export function parseBing(html: string): SearchResult[] {
  const out: SearchResult[] = [];
  const blocks = html.split(/<li class="b_algo"/i).slice(1);
  for (const block of blocks) {
    const anchor = /<h2[^>]*>\s*<a\b([^>]*)>([\s\S]*?)<\/a>/i.exec(block);
    if (!anchor) continue;
    const href = /href="([^"]+)"/i.exec(anchor[1])?.[1] ?? '';
    const title = textOf(anchor[2]);
    if (!href || !title) continue;
    const snippet = /<p class="b_lineclamp[^"]*"[^>]*>([\s\S]*?)<\/p>/i.exec(block);
    out.push({ url: realBingUrl(href), title, content: snippet ? textOf(snippet[1]) : '' });
  }
  return out;
}

const BLOCK_WORDS = /anomaly|unusual traffic|captcha|are you a robot|challenge-platform|verify you are human|access denied|too many requests/i;

function looksBlocked(status: number, body: string): boolean {
  if (status === 202 || status === 403 || status === 429 || status === 503) return true;
  if (status >= 400) return true;
  return BLOCK_WORDS.test(body) && !/result__a|result-link|b_algo/i.test(body);
}

interface ProviderResult {
  results: SearchResult[];
  blocked: boolean;
  skipped: boolean;
  error?: string;
}

async function ddg(query: string, cfg: SearchConfig): Promise<ProviderResult> {
  const urls = [
    `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`,
    `https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(query)}`,
  ];
  let error: string | undefined;
  for (const [index, url] of urls.entries()) {
    let raw: Raw;
    try {
      raw = await get(url, cfg);
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
      continue;
    }
    const results = index === 0 ? parseDdg(raw.body) : parseDdgLite(raw.body);
    if (results.length) return { results, blocked: false, skipped: false };
    if (looksBlocked(raw.status, raw.body)) {
      error = raw.status === 202 ? 'HTTP 202 challenge page (blocked)' : `HTTP ${raw.status} (blocked)`;
      continue;
    }
    error = `HTTP ${raw.status}, no result links`;
  }
  const blocked = Boolean(error && /blocked/i.test(error));
  return { results: [], blocked, skipped: false, error };
}

async function bing(query: string, cfg: SearchConfig): Promise<ProviderResult> {
  const url = `https://www.bing.com/search?q=${encodeURIComponent(query)}&count=${cfg.resultsPerPage}&setlang=en`;
  let raw: Raw;
  try {
    raw = await get(url, cfg);
  } catch (err) {
    return { results: [], blocked: false, skipped: false, error: err instanceof Error ? err.message : String(err) };
  }
  const results = parseBing(raw.body);
  if (results.length) return { results, blocked: false, skipped: false };
  return {
    results: [],
    blocked: looksBlocked(raw.status, raw.body),
    skipped: false,
    error: `HTTP ${raw.status}, no result links`,
  };
}

async function tavily(query: string, cfg: SearchConfig): Promise<ProviderResult> {
  const key = value(cfg.tavilyKeyEnv);
  if (!key) return { results: [], blocked: false, skipped: true, error: `no ${cfg.tavilyKeyEnv}` };
  let status = 0;
  let body = '';
  try {
    await serial(cfg, async () => {
      const res = await fetch('https://api.tavily.com/search', {
        method: 'POST',
        headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          query,
          search_depth: 'basic',
          max_results: cfg.resultsPerPage,
          include_answer: false,
        }),
        signal: AbortSignal.timeout(cfg.timeoutMs),
      });
      status = res.status;
      body = await res.text();
    });
  } catch (err) {
    return { results: [], blocked: false, skipped: false, error: err instanceof Error ? err.message : String(err) };
  }
  // A rejected key is not an outage: report it and let the next provider run.
  if (status === 401 || status === 403) {
    return { results: [], blocked: false, skipped: true, error: `key rejected (HTTP ${status})` };
  }
  if (!status.toString().startsWith('2')) {
    return { results: [], blocked: status === 429, skipped: false, error: `HTTP ${status}` };
  }
  try {
    const data = JSON.parse(body) as { results?: { title?: string; url?: string; content?: string }[] };
    const results = (data.results ?? [])
      .filter((r) => r.url)
      .map((r) => ({ title: textOf(String(r.title ?? '')), url: String(r.url), content: textOf(String(r.content ?? '')) }));
    return { results, blocked: false, skipped: false };
  } catch {
    return { results: [], blocked: false, skipped: false, error: 'unreadable JSON' };
  }
}

const RUNNERS: Record<SearchProvider, (q: string, cfg: SearchConfig) => Promise<ProviderResult>> = {
  ddg,
  tavily,
  bing,
};

// Providers that blocked us in this run. No further request goes to them.
const blockedThisRun = new Set<SearchProvider>();

async function runProvider(provider: SearchProvider, query: string, cfg: SearchConfig): Promise<ProviderResult> {
  let last: ProviderResult = { results: [], blocked: false, skipped: false, error: 'not tried' };
  for (let attempt = 1; attempt <= Math.max(1, cfg.maxTries); attempt++) {
    last = await RUNNERS[provider](query, cfg);
    if (last.results.length || last.skipped || last.blocked) return last;
    if (attempt < cfg.maxTries) await sleep(cfg.backoffMs * attempt);
  }
  return last;
}

// Try each provider in order. The first one that returns results wins and its
// name travels with every result. An empty or blocked provider hands over to
// the next. A provider that blocks us is not asked again in this run.
export async function searchQuery(query: string, only?: SearchProvider): Promise<SearchOutcome> {
  const cfg = rulesConfig.search;
  const order = only ? [only] : cfg.order;
  const attempts: ProviderAttempt[] = [];
  for (const provider of order) {
    if (blockedThisRun.has(provider)) {
      attempts.push({ provider, count: 0, blocked: true, skipped: true, error: 'blocked earlier in this run' });
      continue;
    }
    const out = await runProvider(provider, query, cfg);
    attempts.push({ provider, count: out.results.length, blocked: out.blocked, skipped: out.skipped, error: out.error });
    if (out.blocked && cfg.hardStopOnBlock) blockedThisRun.add(provider);
    if (out.results.length) {
      return { provider, results: out.results.slice(0, cfg.resultsPerPage), attempts, allFailed: false };
    }
  }
  const allFailed = attempts.length > 0 && attempts.every((a) => a.skipped || a.blocked || Boolean(a.error));
  return { provider: null, results: [], attempts, allFailed };
}

export function blockedProviders(): SearchProvider[] {
  return [...blockedThisRun];
}

export function resetProviders(): void {
  blockedThisRun.clear();
}
