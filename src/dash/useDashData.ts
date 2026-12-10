// Loads what the phone page shows: leads (database or file), and the calls,
// deals, replies and sent emails when the database is on. Sync pulls the newest
// copy and sends anything that waited on the phone.
import { useCallback, useEffect, useState } from 'react';
import { loadRemoteLeads } from '../lib/leadSource';
import type { Lead } from '../lib/types';
import { activeSession } from '../lib/dash/auth';
import {
  flushPending,
  loadCalls,
  loadDeals,
  loadReplies,
  loadSent,
  pendingCount,
  type CallRecord,
  type DealRecord,
  type ReplyRow,
  type SentMail,
} from '../lib/dash/db';

export interface DashData {
  loading: boolean;
  leads: Lead[];
  source: 'supabase' | 'file' | 'none';
  calls: CallRecord[];
  deals: DealRecord[];
  replies: ReplyRow[];
  sent: SentMail[];
  pending: number;
  error: string | null;
  loadedAt: string | null;
  reload: () => Promise<void>;
  appendCall: (call: CallRecord) => void;
  appendDeal: (deal: DealRecord) => void;
  updateDeal: (id: string, patch: Partial<DealRecord>) => void;
  updateReply: (id: string, patch: Partial<ReplyRow>) => void;
}

export function useDashData(): DashData {
  const [state, setState] = useState<Omit<DashData, 'reload' | 'appendCall' | 'appendDeal' | 'updateDeal' | 'updateReply'>>({
    loading: true,
    leads: [],
    source: 'none',
    calls: [],
    deals: [],
    replies: [],
    sent: [],
    pending: 0,
    error: null,
    loadedAt: null,
  });

  const reload = useCallback(async () => {
    setState((prev) => ({ ...prev, loading: true, error: null }));
    try {
      const session = await activeSession().catch(() => null);
      if (session) await flushPending().catch(() => 0);
      const remote = await loadRemoteLeads();
      let calls: CallRecord[] = [];
      let deals: DealRecord[] = [];
      let replies: ReplyRow[] = [];
      let sent: SentMail[] = [];
      let dbError: string | null = null;
      if (session) {
        const [c, d, r, s] = await Promise.allSettled([loadCalls(), loadDeals(), loadReplies(), loadSent()]);
        if (c.status === 'fulfilled') calls = c.value;
        if (d.status === 'fulfilled') deals = d.value;
        if (r.status === 'fulfilled') replies = r.value;
        if (s.status === 'fulfilled') sent = s.value;
        if ([c, d, r, s].some((x) => x.status === 'rejected')) dbError = 'One list did not load. Tap Sync to try again.';
      }
      setState((prev) => ({
        ...prev,
        loading: false,
        leads: remote.leads,
        source: remote.source,
        calls,
        deals,
        replies,
        sent,
        pending: pendingCount(),
        error: dbError ?? remote.error ?? null,
        loadedAt: new Date().toISOString(),
      }));
    } catch (err) {
      setState((prev) => ({ ...prev, loading: false, error: err instanceof Error ? err.message : 'Could not load the desk.' }));
    }
  }, []);

  const appendCall = useCallback((call: CallRecord) => {
    setState((prev) => ({ ...prev, calls: [call, ...prev.calls] }));
  }, []);

  const appendDeal = useCallback((deal: DealRecord) => {
    setState((prev) => ({ ...prev, deals: [deal, ...prev.deals] }));
  }, []);

  const updateDeal = useCallback((id: string, patch: Partial<DealRecord>) => {
    setState((prev) => ({ ...prev, deals: prev.deals.map((row) => (row.id === id ? { ...row, ...patch } : row)) }));
  }, []);

  const updateReply = useCallback((id: string, patch: Partial<ReplyRow>) => {
    setState((prev) => ({ ...prev, replies: prev.replies.map((row) => (row.id === id ? { ...row, ...patch } : row)) }));
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { ...state, reload, appendCall, appendDeal, updateDeal, updateReply };
}
