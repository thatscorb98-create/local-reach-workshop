import type { Lead } from './types';
import { loadSupabaseLeads, supabaseConfigured } from './supabase';

export interface RemoteLeads {
  leads: Lead[];
  source: 'supabase' | 'file' | 'none';
  fetchedAt?: string;
  error?: string;
}

interface LeadsFile {
  fetchedAt?: string | null;
  leads?: Lead[];
}

// Supabase wins when it is configured. Otherwise the site reads the file that
// `npm run find:leads` writes. If neither has anything, it returns no leads:
// the app never falls back to invented rows.
export async function loadRemoteLeads(): Promise<RemoteLeads> {
  if (supabaseConfigured()) {
    try {
      const leads = await loadSupabaseLeads();
      return { leads, source: 'supabase' };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Supabase request failed';
      const file = await loadFileLeads();
      return {
        ...file,
        error: `Supabase is configured but did not load (${message}). ${file.leads.length ? 'Showing the local leads file instead.' : 'No local leads file either.'}`,
      };
    }
  }
  return loadFileLeads();
}

async function loadFileLeads(): Promise<RemoteLeads> {
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}data/leads.json`, { headers: { accept: 'application/json' } });
    if (!res.ok) return { leads: [], source: 'none' };
    const data = (await res.json()) as LeadsFile;
    const leads = (data.leads ?? []).filter((l): l is Lead => Boolean(l && l.id && l.business));
    return { leads, source: leads.length ? 'file' : 'none', fetchedAt: data.fetchedAt ?? undefined };
  } catch {
    return { leads: [], source: 'none' };
  }
}
