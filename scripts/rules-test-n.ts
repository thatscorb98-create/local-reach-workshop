// 37. The lead store: a write is atomic, merges by lead id, and a shrink needs
// the explicit --allow-shrink flag.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { lead, pass } from './lib/testKit';
import { allowShrinkFlag, mergeLeads, readStore, saveOneLead, saveStore, StoreShrinkError } from './lib/store.mjs';

const dir = await mkdtemp(path.join(os.tmpdir(), 'lrw-store-'));
const file = path.join(dir, 'leads.json');
const a = lead({ id: 'lead-a', business: 'Alpha Cafe' });
const b = lead({ id: 'lead-b', business: 'Beta Cafe' });
const c = lead({ id: 'lead-c', business: 'Gamma Cafe' });

await saveStore([a, b], { file });
assert.equal((await readStore(file)).leads.length, 2);

// Merge by id: a writer that loaded an old list cannot drop a lead.
await saveStore([a], { file });
assert.equal((await readStore(file)).leads.length, 2, 'a stale one-lead list does not remove the other lead');
assert.deepEqual(mergeLeads([a], [b]).map((l) => l.id).sort(), ['lead-a', 'lead-b']);

// An empty result never clears the store.
await saveStore([], { file });
assert.equal((await readStore(file)).leads.length, 2, 'an empty write leaves the store complete');

// A partial row with no id is not written.
await saveStore([{ business: 'No Id Cafe' } as never], { file });
assert.equal((await readStore(file)).leads.length, 2);

// A deliberate replacement cannot shrink without the flag, and the file stays.
await assert.rejects(
  () => saveStore([a], { file, replace: true }),
  (err: unknown) => err instanceof StoreShrinkError,
);
assert.equal((await readStore(file)).leads.length, 2, 'the refused write left the file intact');

// With the flag it replaces, and the file is still valid JSON.
await saveStore([a, c], { file, replace: true, allowShrink: true });
const replaced = JSON.parse(await readFile(file, 'utf8'));
assert.deepEqual(replaced.leads.map((l: { id: string }) => l.id), ['lead-a', 'lead-c']);

// A single lead update merges by id and never drops the rest.
await saveOneLead({ ...a, status: 'contacted' }, { file });
const updated = await readStore(file);
assert.equal(updated.leads.length, 2);
assert.equal(updated.leads.find((l: { id: string }) => l.id === 'lead-a')?.status, 'contacted');

// No temp file is left behind, and the flag is explicit.
assert.deepEqual((await readdir(dir)).filter((name) => name !== 'leads.json'), []);
assert.equal(allowShrinkFlag(['--dry-run']), false);
assert.equal(allowShrinkFlag(['--dry-run', '--allow-shrink']), true);

await rm(dir, { recursive: true, force: true });
pass('store: writes are atomic and merge by id, an empty or partial write never clears the file, and a shrink needs --allow-shrink');
