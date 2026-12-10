import { useEffect, useState } from 'react';
import type { DashData } from './useDashData';
import { dashConfig, money } from '../lib/dash/config';
import { callQueue, lastContact } from '../lib/dash/model';
import { writeLeadStatus, writeRow, type CallRecord, type DealRecord } from '../lib/dash/db';

export function CallList({ data }: { data: DashData }) {
  const queue = callQueue(data.leads, data.calls, data.deals);
  const [index, setIndex] = useState(0);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);

  const current = queue[Math.min(index, Math.max(queue.length - 1, 0))];

  useEffect(() => {
    setNote('');
  }, [current?.id]);

  if (!current) {
    return (
      <div className="dash-shell">
        <h1 className="dash-h1">Calls done.</h1>
        <p className="dash-sub">No lead is waiting for a call. Tap Sync after the finder adds more.</p>
        <a className="dash-btn" href="#/app/today">Back to today</a>
      </div>
    );
  }

  const lead = current;
  const last = lastContact(lead, data.calls, data.deals);

  async function choose(outcomeId: string) {
    if (busy) return;
    setBusy(true);
    const outcome = dashConfig.callOutcomes.find((o) => o.id === outcomeId);
    const at = new Date().toISOString();
    const call: CallRecord = {
      id: crypto.randomUUID(),
      lead_id: lead.id,
      business: lead.business,
      outcome: outcomeId,
      at,
      note: note.trim() || null,
    };
    await writeRow('calls', { ...call });
    data.appendCall(call);

    if (outcome?.leadStatus) {
      await writeLeadStatus(lead.id, outcome.leadStatus);
      data.setLeadStatus(lead.id, outcome.leadStatus);
    }

    if (outcome?.dealStage) {
      const stage = dashConfig.dealStages.find((s) => s.id === outcome.dealStage);
      const deal: DealRecord = {
        id: crypto.randomUUID(),
        lead_id: lead.id,
        business: lead.business,
        amount_cents: Math.round(lead.offer.price * 100),
        stage: outcome.dealStage,
        note: note.trim() || (stage ? `${stage.label} on a call` : null),
        at,
      };
      await writeRow('deals', { ...deal });
      data.appendDeal(deal);
    }

    setSaved(`${lead.business}: ${outcome?.label ?? outcomeId}`);
    setIndex((n) => n + 1);
    setBusy(false);
  }

  return (
    <div className="dash-shell">
      <div className="dash-meta" style={{ marginTop: 16 }}>
        Call {Math.min(index + 1, queue.length)} of {queue.length} · score {lead.score}
      </div>

      <div className="dash-card" style={{ marginTop: 10 }}>
        <h1 className="dash-big-name">{lead.business}</h1>
        <div className="dash-meta">
          {lead.category}
          {lead.neighborhood ? ` · ${lead.neighborhood}` : ''}
        </div>
        <a className="dash-phone" href={`tel:${(lead.phone ?? '').replace(/[^\d+]/g, '')}`}>
          {lead.phone}
        </a>
        <a className="dash-btn primary" href={`tel:${(lead.phone ?? '').replace(/[^\d+]/g, '')}`} style={{ minHeight: 64, fontSize: 20, marginTop: 8 }}>
          Call
        </a>

        <div className="dash-reason">
          <strong>Why: </strong>
          {lead.reason}
        </div>
        <div className="dash-meta">
          Offer: {lead.offer.label} · {money(lead.offer.price)} {lead.offer.priceNote}
        </div>
        {last ? <div className="dash-meta">Last contact: {new Date(last.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} · {last.label}</div> : null}
      </div>

      <div className="dash-field" style={{ marginTop: 6 }}>
        <label htmlFor="call-note">Note, optional</label>
        <input id="call-note" className="dash-input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Gate code, best time, owner name" />
      </div>

      <div className="dash-outcomes">
        {dashConfig.callOutcomes.map((outcome) => (
          <button key={outcome.id} className={`dash-btn ${outcome.id === 'sold' ? 'primary' : ''}`} onClick={() => choose(outcome.id)} disabled={busy}>
            {outcome.label}
          </button>
        ))}
      </div>

      {saved ? <div className="dash-banner">{saved} saved.</div> : null}
      <p className="dash-note">Saved with the time. If the phone has no signal, the note waits here and goes out on Sync.</p>

      <a className="dash-btn quiet" href={`#/app/lead/${lead.id}`}>
        Open the full lead
      </a>
    </div>
  );
}
