import { useEffect, useMemo, useState } from 'react';
import { buildSheet, hotCount, logTick, sheetLeads, sheetQueue, sheetShortMessage } from '../lib/callsheet';
import { rulesConfig } from '../lib/rules';
import { callScript } from '../lib/batches';
import { setCallDone, setCallNote, setSheet, todayISO } from '../lib/store';
import { useAppState } from '../lib/useStore';
import { copyText, fmtDate, fmtDateTime } from '../lib/format';
import { navigate } from '../lib/router';
import { BuildDeliverableModal } from '../components/BuildDeliverableModal';
import { EmptyState, Notice, OfferChip, ScoreValue } from '../components/ui';
import type { Lead } from '../lib/types';

export function CallsPage() {
  const state = useAppState();
  const date = todayISO();
  const existing = state.sheets[date];
  const sheet = useMemo(() => buildSheet(state.leads, date, existing), [state.leads, date, existing]);
  const rows = sheetLeads(sheet, state.leads);
  const queue = sheetQueue(state.leads, sheet);
  const doneMap = state.calls[date]?.done ?? {};
  const notes = state.calls[date]?.notes ?? {};
  const doneCount = rows.filter((r) => doneMap[r.lead.id]).length;
  const [building, setBuilding] = useState<Lead | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    if (!existing || JSON.stringify(existing) !== JSON.stringify(sheet)) setSheet(date, sheet);
  }, [date, existing, sheet]);

  async function copyScript(lead: Lead) {
    const ok = await copyText(callScript(lead));
    if (ok) {
      setCopied(lead.id);
      setTimeout(() => setCopied(null), 1600);
    }
  }

  const short = sheetShortMessage(sheet);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="eyebrow">Calls · {fmtDate(date)}</div>
          <h1>The {rulesConfig.callSheet.size}-call sheet.</h1>
          <p className="sub">
            A fixed sheet: {rulesConfig.callSheet.size} maximum, hot leads ({rulesConfig.callSheet.hotMin}+) first, then{' '}
            {rulesConfig.callSheet.warmMin}–{rulesConfig.callSheet.hotMin - 1} with a phone to fill the gaps. Only a tick or a 10-point swap changes it.
          </p>
        </div>
        <div className="row">
          <span className="chip">{doneCount} of {rows.length} done</span>
          <span className="chip">{hotCount(sheet)} hot</span>
          <button className="btn sm" onClick={() => navigate('/calls/queue')}>
            Queue {queue.length}
          </button>
        </div>
      </div>

      {short ? <Notice tone="warn">{short}</Notice> : null}

      <div className="card tight" style={{ marginBottom: 12 }}>
        <div className="row spread">
          <div className="small muted">Call progress</div>
          <div className="small">
            <strong>{doneCount}</strong> / {rows.length} · sheet made {fmtDateTime(sheet.createdAt)}
          </div>
        </div>
        <div className="meter" style={{ marginTop: 7, height: 6 }}>
          <span style={{ width: `${rows.length ? Math.round((doneCount / rows.length) * 100) : 0}%` }} />
        </div>
      </div>

      {rows.length === 0 ? (
        <EmptyState title="No call-ready leads yet">
          {state.leads.length === 0
            ? 'No leads loaded yet. Run npm run find:leads, then npm run enrich, or import a CSV on the Leads page.'
            : `No lead has a phone and a score of ${rulesConfig.callSheet.warmMin} or more. Run npm run enrich to find phone numbers, or run the finder again.`}
        </EmptyState>
      ) : (
        <div className="stack">
          {rows.map(({ lead, result }, index) => {
            const done = Boolean(doneMap[lead.id]);
            return (
              <div className={`call-card ${done ? 'done' : ''}`} key={lead.id}>
                <div className="row spread" style={{ alignItems: 'flex-start' }}>
                  <div>
                    <div className="row tight" style={{ marginBottom: 4 }}>
                      <span className="chip">#{index + 1}</span>
                      {sheet.slots[index]?.kind === 'hot' ? <span className="chip ok">Hot</span> : <span className="chip">Warm</span>}
                      <OfferChip offer={result.bestOffer} />
                      {done ? <span className="chip ok">Called</span> : null}
                    </div>
                    <button className="link-title" onClick={() => navigate(`/lead/${lead.id}`)}>
                      {lead.business}
                    </button>
                    <p className="small muted">
                      {lead.category} · {lead.neighborhood}
                      {lead.countryCode ? `, ${lead.countryCode}` : ''}
                      {lead.phone ? ` · ${lead.phone}` : ''}
                    </p>
                  </div>
                  <div style={{ display: 'grid', justifyItems: 'end', gap: 6 }}>
                    <ScoreValue score={result.score} band={result.band} />
                    <button className="btn sm ghost" onClick={() => navigate(`/lead/${lead.id}`)}>
                      Profile ↗
                    </button>
                  </div>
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
                </div>

                <div className="script">{callScript(lead)}</div>

                <label className="check">
                  <input
                    type="checkbox"
                    checked={done}
                    onChange={(e) => {
                      setCallDone(date, lead.id, e.target.checked);
                      setSheet(date, logTick(sheet, lead, result.score, e.target.checked));
                    }}
                  />
                  Call done
                </label>
                <textarea
                  className="textarea"
                  style={{ minHeight: 56 }}
                  placeholder="Quick note: who you spoke to, what they need, what you sent"
                  defaultValue={notes[lead.id] ?? ''}
                  onBlur={(e) => setCallNote(date, lead.id, e.target.value)}
                />
              </div>
            );
          })}
        </div>
      )}

      <div className="card" style={{ marginTop: 16 }}>
        <div className="row spread">
          <div>
            <div className="eyebrow">Swaps log</div>
            <h3>Every change to the sheet.</h3>
          </div>
          <button className="btn sm" onClick={() => navigate('/calls/queue')}>
            Open queue
          </button>
        </div>
        {sheet.events.length ? (
          <div className="stack-sm" style={{ marginTop: 8 }}>
            {sheet.events
              .slice()
              .reverse()
              .map((event, i) => (
                <div className="small swap-line" key={`${event.at}-${i}`}>
                  <span className="mono">{fmtDateTime(event.at)}</span> —{' '}
                  {event.kind === 'swap'
                    ? `${event.inBusiness} (${event.inScore}) took the place of ${event.outBusiness} (${event.outScore}). ${event.reason}`
                    : event.kind === 'fill'
                      ? `${event.inBusiness} (${event.inScore}) filled a place. ${event.reason}`
                      : `${event.inBusiness} (${event.inScore}): ${event.reason}`}
                </div>
              ))}
          </div>
        ) : (
          <p className="small muted" style={{ marginTop: 6 }}>
            No sheet events yet. A swap needs a queued lead with a phone that scores at least {rulesConfig.callSheet.swapMargin} points above
            the lowest lead on the sheet.
          </p>
        )}
        <p className="small muted" style={{ marginTop: 8 }}>
          The sheet never holds more than {rulesConfig.callSheet.size} leads. A queued lead waits on the Queue page with its score.
        </p>
      </div>

      {building ? <BuildDeliverableModal lead={building} onClose={() => setBuilding(null)} /> : null}
    </div>
  );
}
