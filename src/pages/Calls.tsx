import { useState } from 'react';
import { callsBatch, callScript } from '../lib/batches';
import { setCallDone, setCallNote, todayISO } from '../lib/store';
import { useAppState } from '../lib/useStore';
import { copyText, fmtDate, fmtDateTime } from '../lib/format';
import { scoreLead } from '../lib/scoring';
import { navigate } from '../lib/router';
import { BuildDeliverableModal } from '../components/BuildDeliverableModal';
import { CopyButton, EmptyState, Notice, OfferChip, ScoreValue } from '../components/ui';
import type { Lead } from '../lib/types';

export function CallsPage() {
  const state = useAppState();
  const date = todayISO();
  const leads = callsBatch(state.leads, date, state.sent);
  const doneMap = state.calls[date]?.done ?? {};
  const notes = state.calls[date]?.notes ?? {};
  const doneCount = leads.filter((l) => doneMap[l.id]).length;
  const [building, setBuilding] = useState<Lead | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  async function copyScript(lead: Lead) {
    const ok = await copyText(callScript(lead));
    if (ok) {
      setCopied(lead.id);
      setTimeout(() => setCopied(null), 1600);
    }
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="eyebrow">Calls · {fmtDate(date)}</div>
          <h1>Today’s {leads.length} calls.</h1>
          <p className="sub">Top scored leads with a phone number that no email batch has touched. Each one has its own script from its own facts.</p>
        </div>
        <div className="row">
          <span className="chip">{doneCount} of {leads.length} done</span>
        </div>
      </div>

      <div className="card tight" style={{ marginBottom: 12 }}>
        <div className="row spread">
          <div className="small muted">Call progress</div>
          <div className="small">
            <strong>{doneCount}</strong> / {leads.length}
          </div>
        </div>
        <div className="meter" style={{ marginTop: 7, height: 6 }}>
          <span style={{ width: `${leads.length ? Math.round((doneCount / leads.length) * 100) : 0}%` }} />
        </div>
      </div>

      <Notice>
        <span>
          Call in score order. The script uses the lead’s real Google numbers and website status. Mark the box when the call is done, and
          write one line in the note so the next call starts warmer.
        </span>
      </Notice>

      <div className="stack" style={{ marginTop: 12 }}>
        {leads.length === 0 ? (
          <EmptyState title="No calls in today’s batch">
            {state.leads.length === 0
              ? 'No leads loaded yet. Run npm run find:leads or import a CSV on the Leads page.'
              : 'Every lead with a phone is already contacted, opted out, or emailed. Run the finder again or import new rows.'}
          </EmptyState>
        ) : (
          leads.map((lead) => {
            const result = scoreLead(lead);
            const done = Boolean(doneMap[lead.id]);
            return (
              <div className={`call-card ${done ? 'done' : ''}`} key={lead.id}>
                <div className="row spread" style={{ alignItems: 'flex-start' }}>
                  <div>
                    <div className="row tight" style={{ marginBottom: 4 }}>
                      <span className="chip">#{leads.indexOf(lead) + 1}</span>
                      <OfferChip offer={result.bestOffer} />
                      {done ? <span className="chip ok">Called</span> : null}
                    </div>
                    <h3 style={{ fontSize: 15 }}>{lead.business}</h3>
                    <p className="small muted">
                      {lead.category} · {lead.neighborhood}{lead.phone ? ` · ${lead.phone}` : ''}
                    </p>
                  </div>
                  <ScoreValue score={result.score} band={result.band} />
                </div>

                <div className="row tight">
                  {lead.phone ? (
                    <a className="btn sm primary" href={`tel:${lead.phone}`}>
                      Call {lead.phone}
                    </a>
                  ) : null}
                  <button className="btn sm" onClick={() => copyScript(lead)}>
                    {copied === lead.id ? 'Script copied' : 'Copy script'}
                  </button>
                  <button className="btn sm" onClick={() => setBuilding(lead)}>
                    Build preview
                  </button>
                  <button className="btn sm ghost" onClick={() => navigate(`/leads/${lead.id}`)}>
                    Open lead ↗
                  </button>
                </div>

                <div className="script">{callScript(lead)}</div>

                {lead.builds?.length ? (
                  <div className="small muted">
                    Built for this lead: {lead.builds[lead.builds.length - 1].kind} preview ·{' '}
                    {fmtDateTime(lead.builds[lead.builds.length - 1].at)}
                  </div>
                ) : null}

                <label className="check">
                  <input type="checkbox" checked={done} onChange={(e) => setCallDone(date, lead.id, e.target.checked)} />
                  Call done
                </label>
                <textarea
                  className="textarea"
                  style={{ minHeight: 56 }}
                  placeholder="Call note: who you spoke to, what they need, what you sent"
                  defaultValue={notes[lead.id] ?? ''}
                  onBlur={(e) => setCallNote(date, lead.id, e.target.value)}
                />
              </div>
            );
          })
        )}
      </div>

      {building ? <BuildDeliverableModal lead={building} onClose={() => setBuilding(null)} /> : null}
    </div>
  );
}
