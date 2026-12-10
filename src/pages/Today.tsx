import { emailConfig, scoreLead } from '../lib/scoring';
import { callsBatch, emailRows, todayLeads } from '../lib/batches';
import { todayISO } from '../lib/store';
import { useAppState } from '../lib/useStore';
import { fmtDate } from '../lib/format';
import { navigate } from '../lib/router';
import { LeadCard } from '../components/LeadCard';
import { EmptyState, Notice, Stat } from '../components/ui';

export function TodayPage() {
  const state = useAppState();
  const date = todayISO();
  const leads = todayLeads(state.leads);
  const emails = emailRows(state.leads, state.sent, date, state.emails);
  const calls = callsBatch(state.leads, date, state.sent);
  const sentToday = state.sent.filter((s) => s.date === date).length;
  const ready = emails.filter((e) => e.check.ok).length;
  const held = emails.length - ready;
  const followUps = emails.filter((e) => e.kind === 'follow-up').length;
  const firstCall = calls[0];

  const next = (() => {
    if (!state.leads.length) return 'Load real leads first: run the finder or import a CSV.';
    if (sentToday === 0) return `Send today’s ${emails.length} emails, then make ${calls.length} calls. Start with ${firstCall?.business ?? 'the top lead'}.`;
    if (ready > 0 && sentToday < emails.length) return `${ready} emails are still ready. Finish the batch, then call ${firstCall?.business ?? 'your top lead'}.`;
    if (firstCall) return `Emails are done for today. Call ${firstCall.business} first — ${scoreLead(firstCall).score} score, ${scoreLead(firstCall).bestOffer.label} fit.`;
    return 'Emails and calls are done. Build a preview for the warmest lead while it is fresh.';
  })();

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="eyebrow">Today · {fmtDate(date)}</div>
          <h1>Your desk for {fmtDate(date).split(',')[0]}.</h1>
          <p className="sub">
            {leads.length} leads ranked · {emails.length} emails built · {calls.length} calls queued. Lists use today’s date and your
            current weights, and sent counts reset at midnight.
          </p>
        </div>
        <div className="row">
          <span className="chip">{emailConfig.daily.emailCap} emails a day max</span>
          <span className="chip">{emailConfig.daily.followUpAfterDays}-day follow-up</span>
        </div>
      </div>

      {state.loadStatus === 'error' && state.loadError ? (
        <Notice tone="warn">
          <span>
            <strong>Leads did not load.</strong> {state.loadError}
          </span>
        </Notice>
      ) : null}

      {!state.leads.length ? (
        <div className="card" style={{ marginBottom: 14 }}>
          <EmptyState
            title="No leads loaded yet"
            action={
              <div className="row tight">
                <button className="btn primary" onClick={() => navigate('/leads')}>
                  Import a CSV
                </button>
                <button className="btn" onClick={() => navigate('/how')}>
                  How loading works
                </button>
              </div>
            }
          >
            This desk has no businesses in it and never falls back to made-up rows. Run <span className="mono">npm run find:leads</span> to
            search Cleveland with Tavily and write <span className="mono">public/data/leads.json</span>, or import a spreadsheet on the Leads
            page. When Supabase is configured the site reads that table instead.
          </EmptyState>
        </div>
      ) : null}

      <div className="card" style={{ borderColor: 'var(--accent-line)', background: 'var(--accent-soft)', marginBottom: 12 }}>
        <div className="row spread" style={{ alignItems: 'flex-start' }}>
          <div>
            <div className="eyebrow" style={{ color: 'var(--accent-ink)' }}>Next action</div>
            <h2 style={{ fontFamily: 'inherit', maxWidth: '62ch', fontSize: 17 }}>{next}</h2>
          </div>
          <div className="row tight">
            <button className="btn primary" onClick={() => navigate('/emails')}>
              Open emails
            </button>
            <button className="btn" onClick={() => navigate('/calls')}>
              Open calls
            </button>
          </div>
        </div>
      </div>

      <div className="stat-row" style={{ marginBottom: 14 }}>
        <Stat value={leads.length} label="Leads today" foot={`${state.leads.length} in the full list`} />
        <Stat value={`${sentToday}/${emailConfig.daily.emailCap}`} label="Emails sent today" foot={held ? `${held} held by the check` : `${ready} ready to send`} />
        <Stat value={`${Object.values(state.calls[date]?.done ?? {}).filter(Boolean).length}/${calls.length}`} label="Calls done" foot="Notes save as you type" />
      </div>

      <Notice>
        <span>
          Every lead here came from a real search result or a CSV you imported, and every field that was not in the source stays empty.
          Open a lead to see the source links under “Where this came from”. Follow-ups go out {emailConfig.daily.followUpAfterDays} days
          after the first email, once, and never to a lead that replied.
        </span>
      </Notice>

      <div className="row spread" style={{ margin: '20px 0 10px' }}>
        <div>
          <div className="eyebrow">Start here</div>
          <h2>Highest scores for today</h2>
        </div>
        <button className="btn sm" onClick={() => navigate('/leads')}>
          All leads
        </button>
      </div>

      {leads.length === 0 && state.leads.length > 0 ? (
        <EmptyState title="No leads in today’s batch">
          Every lead is contacted, replied, or held out. Run the finder again or import new rows on the Leads page.
        </EmptyState>
      ) : (
        <div className="lead-grid">
          {leads.slice(0, 8).map((lead) => (
            <LeadCard key={lead.id} lead={lead} />
          ))}
        </div>
      )}

      <div className="card" style={{ marginTop: 18 }}>
        <div className="eyebrow">The day, in order</div>
        <div className="stack-sm" style={{ marginTop: 8 }}>
          <div className="row spread">
            <span>
              <strong>1. Send the email batch.</strong>{' '}
              <span className="small muted">One at a time, slow pace, {emailConfig.daily.emailCap} max{followUps ? `, ${followUps} follow-up${followUps === 1 ? '' : 's'} due` : ''}.</span>
            </span>
            <button className="btn sm" onClick={() => navigate('/emails')}>
              {sentToday ? `${sentToday} sent` : 'Go to emails'}
            </button>
          </div>
          <div className="divider" style={{ margin: '2px 0' }} />
          <div className="row spread">
            <span>
              <strong>2. Make {calls.length} calls.</strong> <span className="small muted">Script, phone and notes on one screen.</span>
            </span>
            <button className="btn sm" onClick={() => navigate('/calls')}>
              Go to calls
            </button>
          </div>
          <div className="divider" style={{ margin: '2px 0' }} />
          <div className="row spread">
            <span>
              <strong>3. Build a preview mid-call.</strong> <span className="small muted">Website, review replies, social plan or design sheet.</span>
            </span>
            <button className="btn sm" onClick={() => navigate('/leads')}>
              Pick a lead
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
