// Loads what the phone page shows. When signed in it reads the lrw_ tables in
// the owner's Supabase project. When the database is not set up it still shows
// the leads file, read only, so the page is never blank for no reason.
import { useCallback, useEffect, useState } from 'react';
import { loadRemoteLeads } from '../lib/leadSource';
import { activeSession } from '../lib/dash/auth';
import {
  flushPending,
  loadCalls,
  loadDeals,
  loadLeads,
  loadReplies,
  loadSent,
  pendingCount,
  type CallRecord,
  type DealRecord,
  type ReplyRow,
  type SentMail,
} from '../lib/dash/db';
import { dashLead, dashLeadFromLead, type DashLead } from '../lib/dash/model';

export interface DashData {
  loading: boolean;
  leads: DashLead[];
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
  setLeadStatus: (id: string, status: string) => void;
}

export function useDashData(): DashData {
  const [state, setState] = useState<Omit<DashData, 'reload' | 'appendCall' | 'appendDeal' | 'updateDeal' | 'updateReply' | 'setLeadStatus'>>({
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
      if (!session) {
        const file = await loadRemoteLeads();
        setState((prev) => ({
          ...prev,
          loading: false,
          leads: file.leads.map(dashLeadFromLead),
          source: file.source === 'none' ? 'none' : 'file',
          calls: [],
          deals: [],
          replies: [],
          sent: [],
          pending: pendingCount(),
          error: null,
        }));
        return;
      }

      await flushPending().catch(() => 0);
      const [l, c, d, r, s] = await Promise.allSettled([loadLeads(), loadCalls(), loadDeals(), loadReplies(), loadSent()]);
      setState((prev) => ({
        ...prev,
        loading: false,
        leads: l.status === 'fulfilled' ? l.value.map(dashLead) : [],
        source: 'supabase',
        calls: c.status === 'fulfilled' ? c.value : [],
        deals: d.status === 'fulfilled' ? d.value : [],
        replies: r.status === 'fulfilled' ? r.value : [],
        sent: s.status === 'fulfilled' ? s.value : [],
        pending: pendingCount(),
        error: l.status === 'rejected' ? 'The leads did not load. Tap Sync to try again.' : null,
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

  const setLeadStatus = useCallback((id: string, status: string) => {
    setState((prev) => ({ ...prev, leads: prev.leads.map((row) => (row.id === id ? { ...row, status } : row)) }));
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { ...state, reload, appendCall, appendDeal, updateDeal, updateReply, setLeadStatus };
}
