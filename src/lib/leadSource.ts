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

async function readLeads(url: string): Promise<LeadsFile | null> {
  try {
    const res = await fetch(url, { headers: { accept: 'application/json' } });
    if (!res.ok) return null;
    return (await res.json()) as LeadsFile;
  } catch {
    return null;
  }
}

// The real leads live in the private data file, so the browser asks the local
// server for them. The public file is an empty placeholder now and is read only
// as a last resort, so an old copy cannot shadow the private one.
async function loadFileLeads(): Promise<RemoteLeads> {
  for (const url of ['/api/leads', `${import.meta.env.BASE_URL}data/leads.json`]) {
    const data = await readLeads(url);
    if (!data) continue;
    const leads = (data.leads ?? []).filter((l): l is Lead => Boolean(l && l.id && l.business));
    if (leads.length) return { leads, source: 'file', fetchedAt: data.fetchedAt ?? undefined };
  }
  return { leads: [], source: 'none' };
}
