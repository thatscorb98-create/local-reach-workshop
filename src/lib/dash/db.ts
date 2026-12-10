// Reads and writes for the dashboard against the lrw_ tables in the owner's
// Supabase project. The page never touches another app's tables.
//
//   lrw_leads    read; the page may change a lead's status only
//   lrw_calls    insert
//   lrw_deals    insert, update; money is stored in cents
//   lrw_replies  insert, update (handled)
//
// A write that cannot reach the database waits on the phone and is sent again
// on the next load or sync, so a call outcome is never lost.
import { activeSession, dashConfigured, dashKey, dashUrl, type Session } from './auth';

export const TABLES = {
  leads: 'lrw_leads',
  calls: 'lrw_calls',
  deals: 'lrw_deals',
  replies: 'lrw_replies',
  emails: 'lrw_emails',
} as const;

export interface LeadRow {
  id: string;
  business: string;
  category: string | null;
  neighborhood: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  website_url: string | null;
  website_status: string | null;
  score: number | null;
  reason: string | null;
  status: string | null;
  enriched: Record<string, unknown> | null;
  fetched_at: string | null;
  updated_at: string | null;
}

export interface CallRecord {
  id: string;
  lead_id: string | null;
  business: string;
  outcome: string;
  at: string;
  note: string | null;
}

export interface DealRecord {
  id: string;
  lead_id: string | null;
  business: string;
  amount_cents: number;
  stage: string;
  note: string | null;
  at: string;
}

export interface ReplyRow {
  id: string;
  lead_id: string | null;
  sender: string;
  subject: string | null;
  preview: string | null;
  draft: string | null;
  at: string;
  handled: boolean;
}

export interface SentMail {
  id: string;
  subject: string | null;
  at: string | null;
  lead_id?: string | null;
  status?: string | null;
  business?: string | null;
  to_email?: string | null;
}

const PENDING_KEY = 'lrw.pending.v1';

interface PendingWrite {
  id: string;
  table: 'calls' | 'deals' | 'replies';
  row: Record<string, unknown>;
  update: boolean;
}

function readPending(): PendingWrite[] {
  try {
    const raw = localStorage.getItem(PENDING_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as PendingWrite[]) : [];
  } catch {
    return [];
  }
}

function writePending(list: PendingWrite[]): void {
  try {
    if (list.length) localStorage.setItem(PENDING_KEY, JSON.stringify(list));
    else localStorage.removeItem(PENDING_KEY);
  } catch {
    // Nothing else to do; the row is still on screen.
  }
}

export function pendingCount(): number {
  return readPending().length;
}

async function headers(session: Session): Promise<Record<string, string>> {
  return {
    apikey: dashKey(),
    authorization: `Bearer ${session.access_token}`,
    'content-type': 'application/json',
    accept: 'application/json',
  };
}

async function get<T>(path: string): Promise<T> {
  if (!dashConfigured()) throw new Error('The database is not set up.');
  let session = await activeSession();
  if (!session) throw new Error('Sign in first.');
  let res = await fetch(`${dashUrl()}/rest/v1/${path}`, { headers: await headers(session) });
  if (res.status === 401) {
    session = await activeSession();
    if (!session) throw new Error('Sign in first.');
    res = await fetch(`${dashUrl()}/rest/v1/${path}`, { headers: await headers(session) });
  }
  if (!res.ok) throw new Error(`Database ${res.status}`);
  return (await res.json()) as T;
}

export const loadLeads = (): Promise<LeadRow[]> =>
  get<LeadRow[]>(`${TABLES.leads}?select=*&order=fetched_at.desc&limit=1000`);
export const loadCalls = (): Promise<CallRecord[]> => get<CallRecord[]>(`${TABLES.calls}?select=*&order=at.desc&limit=500`);
export const loadDeals = (): Promise<DealRecord[]> => get<DealRecord[]>(`${TABLES.deals}?select=*&order=at.desc&limit=500`);
export const loadReplies = (): Promise<ReplyRow[]> => get<ReplyRow[]>(`${TABLES.replies}?select=*&order=at.desc&limit=200`);

// The send log is optional in this project. When the table is absent the two
// email numbers stay at zero and nothing else breaks.
export async function loadSent(): Promise<SentMail[]> {
  // The business and the status are nice to have on the desk. A project whose
  // emails table lacks those columns still loads the two numbers Today needs.
  try {
    return await get<SentMail[]>(`${TABLES.emails}?select=id,subject,at,lead_id,status,business,to_email&order=at.desc&limit=300`);
  } catch {
    try {
      return await get<SentMail[]>(`${TABLES.emails}?select=id,subject,at,lead_id,status&order=at.desc&limit=300`);
    } catch {
      try {
        return await get<SentMail[]>(`${TABLES.emails}?select=id,subject,at&order=at.desc&limit=300`);
      } catch {
        return [];
      }
    }
  }
}

// Insert or update one row. If the database is not reachable, the write waits
// on the phone and goes out on the next sync.
export async function writeRow(
  table: PendingWrite['table'],
  row: Record<string, unknown>,
  update = false,
): Promise<'saved' | 'pending'> {
  if (!dashConfigured()) {
    queue({ id: String(row.id), table, row, update });
    return 'pending';
  }
  const session = await activeSession().catch(() => null);
  if (!session) {
    queue({ id: String(row.id), table, row, update });
    return 'pending';
  }
  try {
    const res = await fetch(`${dashUrl()}/rest/v1/${TABLES[table]}${update ? `?id=eq.${encodeURIComponent(String(row.id))}` : ''}`, {
      method: update ? 'PATCH' : 'POST',
      headers: { ...(await headers(session)), prefer: 'resolution=ignore-duplicates,return=minimal' },
      body: JSON.stringify(row),
    });
    if (!res.ok && res.status !== 409) throw new Error(`Database ${res.status}`);
    return 'saved';
  } catch {
    queue({ id: String(row.id), table, row, update });
    return 'pending';
  }
}

// The one change the page may make to a lead: its status.
export async function writeLeadStatus(leadId: string, status: string): Promise<boolean> {
  const session = await activeSession().catch(() => null);
  if (!dashConfigured() || !session) return false;
  try {
    const res = await fetch(`${dashUrl()}/rest/v1/${TABLES.leads}?id=eq.${encodeURIComponent(leadId)}`, {
      method: 'PATCH',
      headers: { ...(await headers(session)), prefer: 'return=minimal' },
      body: JSON.stringify({ status, updated_at: new Date().toISOString() }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

function queue(write: PendingWrite): void {
  const list = readPending().filter((w) => !(w.table === write.table && w.id === write.id));
  list.push(write);
  writePending(list);
}

// Send everything that waited, oldest first. A row the database already has
// (from an earlier try) is a success, not an error.
export async function flushPending(): Promise<number> {
  if (!dashConfigured()) return readPending().length;
  const session = await activeSession().catch(() => null);
  if (!session) return readPending().length;
  const list = readPending();
  const rest: PendingWrite[] = [];
  for (const write of list) {
    try {
      const res = await fetch(
        `${dashUrl()}/rest/v1/${TABLES[write.table]}${write.update ? `?id=eq.${encodeURIComponent(write.id)}` : ''}`,
        {
          method: write.update ? 'PATCH' : 'POST',
          headers: { ...(await headers(session)), prefer: 'resolution=ignore-duplicates,return=minimal' },
          body: JSON.stringify(write.row),
        },
      );
      if (!res.ok && res.status !== 409) throw new Error(`Database ${res.status}`);
    } catch {
      rest.push(write);
    }
  }
  writePending(rest);
  return rest.length;
}
