// One guarded, atomic writer for the lead store.
//
// Cron kills every command at 5 minutes, so a run can stop at any moment. The
// store must never hold a partial or empty list. Every write therefore goes to a
// temp file in the same folder, is synced, and is renamed into place. A rename
// is atomic on one filesystem: the old file is either fully there or fully
// replaced, never half written.
//
// The writer also merges by lead id, so a script that loaded an older list can
// never drop a lead that another run added. A deliberate removal passes
// replace: true and allowShrink: true (--allow-shrink) after the rows are
// archived. Without the flag, a shrink is refused and the file is not touched.
import { mkdir, open, readFile, rename, unlink } from 'node:fs/promises';
import path from 'node:path';
import { root } from './env.mjs';

export class StoreShrinkError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = 'StoreShrinkError';
    Object.assign(this, details);
  }
}

// The one explicit flag that lets a writer drop rows it has already archived.
export function allowShrinkFlag(argv = process.argv.slice(2)) {
  return argv.includes('--allow-shrink');
}

export async function storePath() {
  const cfg = JSON.parse(await readFile(path.join(root, 'config', 'leads.json'), 'utf8'));
  return path.join(root, cfg.output ?? 'data/leads.json');
}

export async function readStore(file) {
  try {
    const raw = JSON.parse(await readFile(file, 'utf8'));
    const leads = Array.isArray(raw?.leads) ? raw.leads.filter((l) => l && l.id) : [];
    return { fetchedAt: raw?.fetchedAt ?? null, leads };
  } catch {
    return { fetchedAt: null, leads: [] };
  }
}

// Atomic JSON write: temp file -> sync -> rename. A kill leaves the temp file
// behind at worst; the real file still holds the previous complete content.
export async function writeJsonAtomic(file, value) {
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  const text = `${JSON.stringify(value, null, 2)}\n`;
  try {
    const handle = await open(tmp, 'w');
    try {
      await handle.writeFile(text, 'utf8');
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(tmp, file);
    // Make the rename itself durable where the platform allows it.
    try {
      const dir = await open(path.dirname(file), 'r');
      try {
        await dir.sync();
      } finally {
        await dir.close();
      }
    } catch {
      // Some filesystems refuse a directory sync. The rename already happened.
    }
  } catch (err) {
    await unlink(tmp).catch(() => {});
    throw err;
  }
}

export function mergeLeads(existing, incoming) {
  const map = new Map();
  for (const lead of existing ?? []) if (lead && lead.id) map.set(lead.id, lead);
  for (const lead of incoming ?? []) if (lead && lead.id) map.set(lead.id, lead);
  return [...map.values()].sort(
    (a, b) => String(a.business ?? '').localeCompare(String(b.business ?? '')) || String(a.id).localeCompare(String(b.id)),
  );
}

// The store write every script uses.
//   saveStore(leads)                     merge by id, never drops a lead
//   saveStore(leads, { replace: true })  replace the list (archived first)
export async function saveStore(leads, options = {}) {
  const {
    fetchedAt = new Date().toISOString(),
    allowShrink = false,
    replace = false,
    label = 'leads',
    file,
  } = options;
  const target = file ?? (await storePath());
  const previous = await readStore(target);
  const incoming = (leads ?? []).filter((l) => l && l.id);
  const next = replace ? incoming : mergeLeads(previous.leads, incoming);

  // A merge write can never shrink. A replace write needs the flag.
  if (next.length < previous.leads.length && !allowShrink) {
    throw new StoreShrinkError(
      `Refused to write ${label}: ${next.length} leads would replace ${previous.leads.length}. Nothing was written. Archive the rows, then pass --allow-shrink.`,
      { file: target, previous: previous.leads.length, next: next.length },
    );
  }
  if (!replace && !next.length && previous.leads.length) {
    throw new StoreShrinkError(
      `Refused to write ${label}: no lead id was offered and the file holds ${previous.leads.length}. Nothing was written.`,
      { file: target, previous: previous.leads.length, next: 0 },
    );
  }

  await writeJsonAtomic(target, { fetchedAt, leads: next });
  return { file: target, count: next.length, previous: previous.leads.length, skipped: false };
}

// One lead, merged by id. Used by the send and reply scripts, which must never
// rebuild the whole list from a stale read.
export async function saveOneLead(lead, options = {}) {
  const { fetchedAt, file, label = 'lead' } = options;
  if (!lead || !lead.id) throw new Error(`Refused to write a ${label} with no id.`);
  const target = file ?? (await storePath());
  const previous = await readStore(target);
  const next = mergeLeads(previous.leads, [lead]);
  if (next.length < previous.leads.length) {
    throw new StoreShrinkError(`Refused to write ${label}: the store would shrink from ${previous.leads.length} to ${next.length}.`, {
      file: target,
      previous: previous.leads.length,
      next: next.length,
    });
  }
  await writeJsonAtomic(target, { fetchedAt: fetchedAt ?? previous.fetchedAt ?? new Date().toISOString(), leads: next });
  return { file: target, count: next.length };
}
