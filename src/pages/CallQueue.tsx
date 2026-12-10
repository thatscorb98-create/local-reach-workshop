import { useMemo } from 'react';
import { callSheetCsv, callSheetText, sheetLeads, sheetQueue, sheetShortMessage } from '../lib/callsheet';
import { rulesConfig } from '../lib/rules';
import { todayISO } from '../lib/store';
import { useAppState } from '../lib/useStore';
import { navigate } from '../lib/router';
import { CopyButton, EmptyState, Notice, OfferChip, ScoreValue } from '../components/ui';

function downloadFile(name: string, body: string, type: string) {
  const url = URL.createObjectURL(new Blob([body], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

export function CallQueuePage() {
  const state = useAppState();
  const date = todayISO();
  const sheet = state.sheets[date];
  const queue = useMemo(() => sheetQueue(state.leads, sheet), [state.leads, sheet]);
  const short = sheetShortMessage(sheet);
  const calls = useMemo(() => sheetLeads(sheet, state.leads), [state.leads, sheet]);
  const callText = useMemo(() => callSheetText(sheet, state.leads), [state.leads, sheet]);
  const callCsv = useMemo(() => callSheetCsv(sheet, state.leads), [state.leads, sheet]);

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

      <div className="card">
        <div className="row spread" style={{ alignItems: 'flex-start' }}>
          <div>
            <h2>Call list</h2>
            <p className="sub">
              Today’s {calls.length} call{calls.length === 1 ? '' : 's'} as one short line each: name, phone, area, the reason to call, and the first sentence of the script.
            </p>
          </div>
          <div className="row tight">
            <CopyButton text={callText} label="Copy list" />
            <button className="btn sm" onClick={() => downloadFile(`calls-${date}.txt`, callText, 'text/plain;charset=utf-8')}>
              Download .txt
            </button>
            <button className="btn sm" onClick={() => downloadFile(`calls-${date}.csv`, callCsv, 'text/csv;charset=utf-8')}>
              Download CSV
            </button>
          </div>
        </div>
        <pre className="call-list" style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontFamily: 'ui-monospace, SFMono-Regular, monospace', fontSize: 13, lineHeight: 1.55, marginTop: 10 }}>
          {callText || 'No call on today’s sheet has a phone number yet. Run npm run enrich, then open the calls sheet.'}
        </pre>
      </div>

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
