import { useMemo } from 'react';
import { sheetQueue, sheetShortMessage } from '../lib/callsheet';
import { rulesConfig } from '../lib/rules';
import { todayISO } from '../lib/store';
import { useAppState } from '../lib/useStore';
import { navigate } from '../lib/router';
import { EmptyState, Notice, OfferChip, ScoreValue } from '../components/ui';

export function CallQueuePage() {
  const state = useAppState();
  const date = todayISO();
  const sheet = state.sheets[date];
  const queue = useMemo(() => sheetQueue(state.leads, sheet), [state.leads, sheet]);
  const short = sheetShortMessage(sheet);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="eyebrow">Call queue</div>
          <h1>{queue.length} waiting.</h1>
          <p className="sub">
            These leads have a phone and a score of {rulesConfig.callSheet.warmMin} or more but did not fit on today’s {rulesConfig.callSheet.size}
            -call sheet. A lead here takes the lowest slot only when it scores {rulesConfig.callSheet.swapMargin} points higher.
          </p>
        </div>
        <button className="btn" onClick={() => navigate('/calls')}>
          Back to the sheet
        </button>
      </div>

      {short ? <Notice tone="warn">{short}</Notice> : null}

      {queue.length === 0 ? (
        <EmptyState title="The queue is empty">
          Every call-ready lead is on today’s sheet, or none has a phone yet. Run npm run enrich to look for phone numbers.
        </EmptyState>
      ) : (
        <div className="stack">
          {queue.map(({ lead, result }, index) => (
            <div className="card tight queue-row" key={lead.id}>
              <div className="row spread">
                <div>
                  <span className="chip">#{index + 1}</span>{' '}
                  <button className="link-title" onClick={() => navigate(`/lead/${lead.id}`)}>
                    {lead.business}
                  </button>
                  <div className="small muted">
                    {lead.category} · {lead.neighborhood}
                    {lead.countryCode ? `, ${lead.countryCode}` : ''} · {lead.phone}
                  </div>
                </div>
                <div className="row tight">
                  <OfferChip offer={result.bestOffer} />
                  <ScoreValue score={result.score} band={result.band} />
                </div>
              </div>
              <div className="row tight" style={{ marginTop: 6 }}>
                <a className="btn sm" href={`tel:${lead.phone}`}>
                  Call
                </a>
                <button className="btn sm" onClick={() => navigate(`/lead/${lead.id}`)}>
                  Open profile
                </button>
                {sheet ? (
                  <span className="small muted">
                    Lowest on the sheet: {Math.min(...sheet.slots.map((s) => s.score))}. This lead needs {Math.min(...sheet.slots.map((s) => s.score)) + rulesConfig.callSheet.swapMargin}.
                  </span>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
