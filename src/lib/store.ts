import type { AppState, BuildRecord, Lead, LeadStatus, Weights } from './types';
import { scoringConfig } from './scoring';
import seedJson from '../../public/data/leads.seed.json';

const STORAGE_KEY = 'lrw.state.v1';

const seedLeads = (seedJson as unknown as { leads: Lead[] }).leads;

export function todayISO(d = new Date()): string {
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

export function defaultState(): AppState {
  return {
    leads: seedLeads.map((l) => ({ ...l, notes: l.notes ?? [], builds: l.builds ?? [] })),
    weights: { ...scoringConfig.weights },
    presetId: 'balanced',
    emails: {},
    sent: [],
    calls: {},
  };
}

function normalize(saved: Partial<AppState>): AppState {
  const base = defaultState();
  const leads: Lead[] = (saved.leads ?? base.leads).map((l) => ({
    ...l,
    notes: l.notes ?? [],
    builds: l.builds ?? [],
  }));
  // Always keep the sample set complete, even after a partial import.
  for (const seed of base.leads) {
    if (!leads.some((l) => l.id === seed.id)) leads.push(seed);
  }
  return {
    ...base,
    ...saved,
    leads,
    weights: { ...base.weights, ...(saved.weights ?? {}) },
    emails: saved.emails ?? {},
    sent: saved.sent ?? [],
    calls: saved.calls ?? {},
  };
}

function load(): AppState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultState();
    return normalize(JSON.parse(raw) as Partial<AppState>);
  } catch {
    return defaultState();
  }
}

let state: AppState = load();
const listeners = new Set<() => void>();

function persist() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage full or blocked. The app keeps working in memory.
  }
}

export function getState(): AppState {
  return state;
}

export function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function update(updater: (s: AppState) => AppState) {
  state = updater(state);
  persist();
  listeners.forEach((fn) => fn());
}

export function setWeights(weights: Weights, presetId: string) {
  update((s) => ({ ...s, weights, presetId }));
}

export function updateLead(id: string, patch: Partial<Lead>) {
  update((s) => ({ ...s, leads: s.leads.map((l) => (l.id === id ? { ...l, ...patch } : l)) }));
}

export function setLeadStatus(id: string, status: LeadStatus) {
  updateLead(id, {
    status,
    contactedAt: status === 'contacted' ? new Date().toISOString() : undefined,
  });
}

export function addNote(id: string, text: string) {
  update((s) => ({
    ...s,
    leads: s.leads.map((l) =>
      l.id === id
        ? { ...l, notes: [...(l.notes ?? []), { id: crypto.randomUUID(), at: new Date().toISOString(), text }] }
        : l,
    ),
  }));
}

export function addBuild(id: string, build: BuildRecord) {
  update((s) => ({
    ...s,
    leads: s.leads.map((l) => (l.id === id ? { ...l, builds: [...(l.builds ?? []), build] } : l)),
  }));
}

export function setEmailVariant(leadId: string, variant: number) {
  update((s) => ({ ...s, emails: { ...s.emails, [leadId]: variant } }));
}

export function markSent(records: AppState['sent']) {
  update((s) => ({ ...s, sent: [...s.sent, ...records] }));
}

export function setCallDone(date: string, leadId: string, done: boolean) {
  update((s) => {
    const day = s.calls[date] ?? { done: {}, notes: {} };
    return { ...s, calls: { ...s.calls, [date]: { ...day, done: { ...day.done, [leadId]: done } } } };
  });
}

export function setCallNote(date: string, leadId: string, note: string) {
  update((s) => {
    const day = s.calls[date] ?? { done: {}, notes: {} };
    return { ...s, calls: { ...s.calls, [date]: { ...day, notes: { ...day.notes, [leadId]: note } } } };
  });
}

export function mergeLeads(incoming: Lead[], source: Lead['source'], liveMergedAt?: string) {
  update((s) => {
    const leads = [...s.leads];
    for (const lead of incoming) {
      const key = lead.business.trim().toLowerCase();
      const idx = leads.findIndex((l) => l.business.trim().toLowerCase() === key || (lead.phone && l.phone === lead.phone));
      if (idx >= 0) {
        const existing = leads[idx];
        leads[idx] = {
          ...existing,
          ...lead,
          id: existing.id,
          notes: existing.notes ?? [],
          builds: existing.builds ?? [],
          status: existing.status,
          source: existing.source === 'sample' ? lead.source : existing.source,
        };
      } else {
        leads.push({ ...lead, notes: lead.notes ?? [], builds: lead.builds ?? [] });
      }
    }
    return { ...s, leads, importedAt: source === 'csv' ? new Date().toISOString() : s.importedAt, liveMergedAt: liveMergedAt ?? s.liveMergedAt };
  });
}

export function hasSentLead(s: AppState, leadId: string): boolean {
  return s.sent.some((r) => r.leadId === leadId);
}

export function sentCountOn(s: AppState, date: string): number {
  return s.sent.filter((r) => r.date === date).length;
}
