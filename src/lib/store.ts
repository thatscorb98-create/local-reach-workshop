import type { AppState, BuildRecord, Lead, LeadStatus, OutreachInfo, Weights } from './types';
import { scoringConfig } from './scoring';

const STORAGE_KEY = 'lrw.state.v2';

export function todayISO(d = new Date()): string {
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

export function defaultState(): AppState {
  return {
    leads: [],
    weights: { ...scoringConfig.weights },
    presetId: 'balanced',
    emails: {},
    sent: [],
    calls: {},
    outreach: {},
    loadStatus: 'idle',
  };
}

function normalizeLead(l: Lead): Lead {
  return {
    ...l,
    website: l.website ?? { status: 'unknown' },
    google: l.google ?? {},
    social: l.social ?? { platforms: [], lastPostDays: null, known: false },
    branding: l.branding ?? {},
    sources: l.sources ?? [],
    followUps: l.followUps ?? 0,
    notes: l.notes ?? [],
    builds: l.builds ?? [],
    fetchedAt: l.fetchedAt ?? new Date().toISOString(),
  };
}

function normalize(saved: Partial<AppState>): AppState {
  const base = defaultState();
  return {
    ...base,
    ...saved,
    leads: (saved.leads ?? []).map(normalizeLead),
    weights: { ...base.weights, ...(saved.weights ?? {}) },
    emails: saved.emails ?? {},
    sent: saved.sent ?? [],
    calls: saved.calls ?? {},
    outreach: saved.outreach ?? {},
  };
}

function load(): AppState {
  try {
    // v1 held the fictional sample set. Never read it.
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

export function setLoad(patch: Pick<AppState, 'loadStatus'> & Partial<Pick<AppState, 'loadSource' | 'loadError' | 'lastLoadedAt'>>) {
  update((s) => ({ ...s, ...patch }));
}

export function setWeights(weights: Weights, presetId: string) {
  update((s) => ({ ...s, weights, presetId }));
}

export function updateLead(id: string, patch: Partial<Lead>) {
  update((s) => ({ ...s, leads: s.leads.map((l) => (l.id === id ? { ...l, ...patch } : l)) }));
}

export function setLeadStatus(id: string, status: LeadStatus) {
  const at = new Date().toISOString();
  updateLead(id, {
    status,
    contactedAt: status === 'contacted' ? at : undefined,
    repliedAt: status === 'replied' ? at : undefined,
    bouncedAt: status === 'bounced' ? at : undefined,
    doNotContact: status === 'opted_out' ? true : undefined,
  });
}

export function markReplied(id: string) {
  updateLead(id, { status: 'replied', repliedAt: new Date().toISOString() });
}

export function markBounced(id: string) {
  updateLead(id, { status: 'bounced', bouncedAt: new Date().toISOString() });
}

export function setDoNotContact(id: string, value: boolean) {
  updateLead(id, { doNotContact: value, status: value ? 'opted_out' : 'new' });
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
  update((s) => {
    const leads = s.leads.map((lead) => {
      const record = records.find((r) => r.leadId === lead.id);
      if (!record) return lead;
      return {
        ...lead,
        status: 'contacted' as LeadStatus,
        contactedAt: lead.contactedAt ?? record.at,
        lastSentAt: record.at,
        followUps: (lead.followUps ?? 0) + (record.kind === 'follow-up' ? 1 : 0),
      };
    });
    const outreach: Record<string, OutreachInfo> = { ...s.outreach };
    for (const record of records) {
      const prev = outreach[record.leadId] ?? { leadId: record.leadId, sends: 0, followUps: 0 };
      outreach[record.leadId] = {
        ...prev,
        contactedAt: prev.contactedAt ?? record.at,
        lastSentAt: record.at,
        sends: prev.sends + 1,
        followUps: prev.followUps + (record.kind === 'follow-up' ? 1 : 0),
        lastProvider: record.provider,
      };
    }
    return { ...s, leads, outreach, sent: [...s.sent, ...records] };
  });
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

function leadKey(lead: Lead): string {
  return `${lead.business.trim().toLowerCase()}|${lead.neighborhood.trim().toLowerCase()}`;
}

// Merges leads from the finder file or Supabase. The incoming copy wins on
// facts and outreach state (the sender writes those); local notes and built
// previews stay.
export function mergeLeads(incoming: Lead[], source: Lead['source'], mergedAt?: string) {
  update((s) => {
    const leads = [...s.leads];
    for (const raw of incoming) {
      const lead = normalizeLead(raw);
      const key = leadKey(lead);
      const idx = leads.findIndex((l) => l.id === lead.id || leadKey(l) === key);
      if (idx >= 0) {
        const existing = leads[idx];
        leads[idx] = {
          ...existing,
          ...lead,
          id: existing.id,
          notes: existing.notes ?? [],
          builds: existing.builds ?? [],
          source: lead.source,
        };
      } else {
        leads.push(lead);
      }
    }
    return {
      ...s,
      leads,
      importedAt: source === 'csv' ? new Date().toISOString() : s.importedAt,
      lastLoadedAt: mergedAt ?? s.lastLoadedAt,
    };
  });
}

export function hasSentLead(s: AppState, leadId: string): boolean {
  return s.sent.some((r) => r.leadId === leadId);
}

export function sentCountOn(s: AppState, date: string): number {
  return s.sent.filter((r) => r.date === date).length;
}
