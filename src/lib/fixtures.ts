import type { Lead } from './types';

// Fixture leads exist only inside the rule tests. They must never reach
// data/leads.json, a plan row or a send. The gate lives here so the plan, the
// queue and the batch all ask the same question.
export const FIXTURE_REFUSAL = 'Fixture lead — never sent';

type MaybeFixture = Partial<Lead> & { fixture?: boolean };

export function isFixtureLead(lead: MaybeFixture | null | undefined): boolean {
  if (!lead) return false;
  if (lead.fixture === true) return true;
  const id = String(lead.id ?? '').toLowerCase();
  if (id.startsWith('fixture')) return true;
  if (String(lead.source ?? '').toLowerCase() === 'fixture') return true;
  const notes = (lead as { notes?: unknown[] }).notes;
  if (!Array.isArray(notes)) return false;
  return notes.some((note) => typeof note === 'string' && note.toLowerCase().includes('fixture'));
}
