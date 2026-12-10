#!/usr/bin/env node
// Clean the leads whose city and phone do not match.
//
//   npm run clean:leads -- --dry-run
//   npm run clean:leads
//
// The stored source record is the truth. For a lead filed as Ohio with a phone
// from another state, the source address decides:
//   - address in Ohio: the phone is wrong, so it is cleared. The lead stays only
//     when a site or a form is left.
//   - address not in Ohio: the lead was mislabeled, so the state is corrected
//     from the address, and the lead stays only when its city matches.
// A record whose phone, city and source address disagree is never kept.
//
// Every lead of the file is read, not only the Ohio ones, so a wrong state
// cannot hide behind a missing phone. Source records are cached on disk
// (data/osm-record-cache) and the run is serial with a short gap.
import path from 'node:path';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { loadEnv, root } from './lib/env.mjs';
import { loadLeads, storageName } from './lib/leadsStore.mjs';
import { allowShrinkFlag, saveStore, StoreShrinkError, writeJsonAtomic } from './lib/store.mjs';
import { judgePlace, stateCode, stateForArea, areaCode, isTollFree, looksPlaceholder, type PlaceAction } from '../src/lib/place';
import type { Lead } from '../src/lib/types';

await loadEnv();

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const CACHE_DIR = path.join(root, 'data', 'osm-record-cache');
const GAP_MS = 250;

interface OsmTags {
  tags: Record<string, string>;
  fetchedAt: string;
}

async function readJson<T>(file: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(file, 'utf8')) as T;
  } catch {
    return null;
  }
}

// The source record for one lead. Only OpenStreetMap URLs are read; any other
// source is left alone and reported.
async function sourceTags(lead: Lead): Promise<OsmTags | null> {
  const url = (lead.sources ?? []).map((s) => s.url).find((u) => /openstreetmap\.org\/(node|way|relation)\/\d+/.test(u));
  if (!url) return null;
  const m = url.match(/(node|way|relation)\/(\d+)/);
  if (!m) return null;
  const [, type, id] = m;
  const file = path.join(CACHE_DIR, `${type}-${id}.json`);
  const saved = await readJson<OsmTags>(file);
  if (saved) return saved;
  const res = await fetch(`https://api.openstreetmap.org/api/0.6/${type}/${id}.json`, {
    headers: { 'user-agent': 'local-reach-workshop/2.0 (lead cleaner; thatscorb98@gmail.com)', accept: 'application/json' },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) return null;
  const json = (await res.json()) as { elements?: { tags?: Record<string, string> }[] };
  const value = { tags: json.elements?.[0]?.tags ?? {}, fetchedAt: new Date().toISOString() };
  await mkdir(CACHE_DIR, { recursive: true });
  await writeFile(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  await new Promise((r) => setTimeout(r, GAP_MS));
  return value;
}

const { leads, storage } = (await loadLeads()) as { leads: Lead[]; storage: string };
const kept: Lead[] = [];
const removed: { business: string; reason: string }[] = [];
const cleared: string[] = [];
const corrected: { business: string; from: string; to: string }[] = [];
const unread: string[] = [];
let unchanged = 0;

for (const lead of leads) {
  const filed = stateCode((lead.neighborhood ?? '').split(',')[1]);
  const city = (lead.neighborhood ?? '').split(',')[0].trim();
  // Only a phone can contradict the filed state. A lead with no phone, or with
  // a phone from the filed state, is left alone and no page is read.
  const phoneState = lead.phone ? stateForArea(areaCode(lead.phone)) : '';
  // A number a person cannot dial is not a phone. It goes; a site or form keeps
  // the lead.
  if (lead.phone && looksPlaceholder(lead.phone)) {
    const next = { ...lead, phone: undefined };
    if (!next.website?.url && !next.contactForm) {
      removed.push({ business: lead.business, reason: 'The phone number is not dialable, and nothing else reaches the business.' });
    } else {
      cleared.push(lead.business);
      kept.push(next);
    }
    continue;
  }
  // A toll-free number fits every state. Only a phone that belongs to another
  // known state can contradict the file.
  if (!lead.phone || !filed || isTollFree(lead.phone) || !phoneState || phoneState === filed) {
    kept.push(lead);
    unchanged += 1;
    continue;
  }
  const tags = await sourceTags(lead);
  if (!tags) {
    // The source cannot prove the state. The phone is the only thing that
    // contradicts the file, so it goes; the lead stays only with a site or form.
    const next = { ...lead, phone: undefined };
    if (!next.website?.url && !next.contactForm) {
      removed.push({ business: lead.business, reason: 'The source record is not readable, the phone is from another state, and nothing else reaches the business.' });
      unread.push(lead.business);
    } else {
      cleared.push(lead.business);
      kept.push(next);
    }
    continue;
  }
  const addressState = stateCode(tags.tags['addr:state']);
  const addressCity = tags.tags['addr:city'] ?? '';
  if (!addressState) {
    const next = { ...lead, phone: undefined };
    if (!next.website?.url && !next.contactForm) {
      removed.push({ business: lead.business, reason: 'The source address names no state, the phone is from another state, and nothing else reaches the business.' });
    } else {
      cleared.push(lead.business);
      kept.push(next);
    }
    continue;
  }
  const verdict = judgePlace({
    state: filed,
    city,
    phone: lead.phone,
    addressState,
    addressCity: addressCity || city,
    hasSite: Boolean(lead.website?.url),
    hasForm: Boolean(lead.contactForm),
  });
  const act: PlaceAction = verdict.action;
  if (act === 'drop') {
    removed.push({ business: lead.business, reason: verdict.reason });
    continue;
  }
  const next: Lead = { ...lead };
  if (verdict.phone !== lead.phone) {
    next.phone = verdict.phone;
    cleared.push(lead.business);
  }
  if (verdict.state !== filed) {
    next.neighborhood = `${verdict.city}, ${verdict.state}`;
    next.country = verdict.state === 'US' ? next.country : next.country ?? 'United States';
    next.countryCode = 'US';
    corrected.push({ business: lead.business, from: `${city}, ${filed}`, to: next.neighborhood });
  }
  if (!next.phone && !next.website?.url && !next.contactForm) {
    removed.push({ business: lead.business, reason: 'Nothing usable is left: no phone, site or form.' });
    continue;
  }
  if (act === 'keep' && next.phone === lead.phone && next.neighborhood === lead.neighborhood) unchanged += 1;
  kept.push(next);
}

if (!dryRun) {
  // This run removes rows on purpose, so it replaces the list. The guard still
  // refuses a shrink unless --allow-shrink is passed, and the file is untouched
  // when it refuses.
  try {
    await saveStore(kept, {
      replace: true,
      allowShrink: allowShrinkFlag(args),
      label: 'clean:leads',
    });
  } catch (err) {
    if (err instanceof StoreShrinkError) {
      console.error(`\n${err.message}`);
      process.exit(1);
    }
    throw err;
  }
  await writeJsonAtomic(path.join(root, 'data', 'clean-log.json'), { at: new Date().toISOString(), removed, cleared, corrected, unread });
}

console.log(`Clean leads: ${leads.length} read · ${kept.length} kept · ${removed.length} removed · ${cleared.length} phones cleared · ${corrected.length} states corrected · ${unchanged} untouched.`);
console.log(`Storage: ${storage}.${dryRun ? ' DRY RUN: the file was not changed.' : ''}`);
if (removed.length) {
  console.log('\nRemoved:');
  for (const row of removed.slice(0, 40)) console.log(`  ${row.business} — ${row.reason}`);
  if (removed.length > 40) console.log(`  … ${removed.length - 40} more`);
}
if (corrected.length) {
  console.log('\nCorrected state:');
  for (const row of corrected.slice(0, 40)) console.log(`  ${row.business}: ${row.from} → ${row.to}`);
  if (corrected.length > 40) console.log(`  … ${corrected.length - 40} more`);
}
