import { useState } from 'react';
import type { DashData } from './useDashData';
import { dashConfig, money } from '../lib/dash/config';
import { centsToDollars, dollarsToCents, moneyTotals } from '../lib/dash/model';
import { writeRow, type DealRecord } from '../lib/dash/db';

export function Deals({ data }: { data: DashData }) {
  const totals = moneyTotals(data.deals);
  const [business, setBusiness] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [saved, setSaved] = useState<string | null>(null);

  async function setStage(deal: DealRecord, stage: string) {
    await writeRow('deals', { id: deal.id, stage }, true);
    data.updateDeal(deal.id, { stage });
    setSaved(`${deal.business}: ${dashConfig.dealStages.find((s) => s.id === stage)?.label ?? stage}`);
  }

  async function add() {
    const cents = dollarsToCents(amount);
    if (!business.trim() || cents === null) return;
    const deal: DealRecord = {
      id: crypto.randomUUID(),
      lead_id: null,
      business: business.trim(),
      amount_cents: cents,
      stage: 'quoted',
      note: note.trim() || null,
      at: new Date().toISOString(),
    };
    await writeRow('deals', { ...deal });
    data.appendDeal(deal);
    setBusiness('');
    setAmount('');
    setNote('');
    setSaved(`${deal.business}: ${money(centsToDollars(cents))} quoted`);
  }

  return (
    <div className="dash-shell">
      <h1 className="dash-h1">Money.</h1>
      <p className="dash-sub">A deal is quoted, won or lost. One tap changes it.</p>

      <div className="dash-stat-grid">
        <div className="dash-stat">
          <div className="num">{money(centsToDollars(totals.quoted))}</div>
          <div className="lab">Quoted</div>
        </div>
        <div className="dash-stat">
          <div className="num">{money(centsToDollars(totals.won))}</div>
          <div className="lab">Won</div>
        </div>
      </div>

      {data.deals.length ? (
        <>
          <div className="dash-label">Deals</div>
          {data.deals.map((deal) => (
            <div className="dash-card" key={deal.id}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                <div style={{ fontWeight: 640 }}>{deal.business}</div>
                <div style={{ fontWeight: 680 }}>{money(centsToDollars(deal.amount_cents))}</div>
              </div>
              <div className="dash-meta">
                {new Date(deal.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} · {dashConfig.dealStages.find((s) => s.id === deal.stage)?.label ?? deal.stage}
              </div>
              {deal.note ? <div className="dash-meta">{deal.note}</div> : null}
              <div className="dash-chips">
                {dashConfig.dealStages.map((stage) => (
                  <button
                    key={stage.id}
                    className={`dash-chip ${deal.stage === stage.id ? 'ok' : ''}`}
                    style={{ minHeight: 44, padding: '0 16px', fontSize: 15, border: '1px solid var(--dash-line)', background: deal.stage === stage.id ? '#e7f0e9' : '#fff' }}
                    onClick={() => void setStage(deal, stage.id)}
                    aria-pressed={deal.stage === stage.id}
                  >
                    {stage.label}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </>
      ) : (
        <p className="dash-note">No deal yet. The first call that wants a quote adds one.</p>
      )}

      <div className="dash-label">Add a deal</div>
      <div className="dash-card">
        <div className="dash-field">
          <label htmlFor="deal-business">Business</label>
          <input id="deal-business" className="dash-input" value={business} onChange={(e) => setBusiness(e.target.value)} />
        </div>
        <div className="dash-field">
          <label htmlFor="deal-amount">Amount, dollars</label>
          <input id="deal-amount" className="dash-input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="349" />
        </div>
        <div className="dash-field">
          <label htmlFor="deal-note">Note</label>
          <input id="deal-note" className="dash-input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="What they asked for" />
        </div>
        <button className="dash-btn primary" onClick={() => void add()} disabled={!business.trim() || !amount.trim()}>
          Add the deal
        </button>
      </div>

      {saved ? <div className="dash-banner">{saved} saved.</div> : null}
    </div>
  );
}
