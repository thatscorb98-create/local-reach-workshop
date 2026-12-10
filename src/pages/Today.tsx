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
  const firstCall = calls[0];

  const next = (() => {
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
          <span className="chip warn">Sample data</span>
          <span className="chip">{emailConfig.daily.emailCap} emails a day max</span>
        </div>
      </div>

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

      <Notice tone="warn">
        <span>
          <strong>Sample data.</strong> All 60 businesses, phones and emails here are fictional (555-01xx, example.com). Add your own
          leads with a CSV on the Leads page. Real Cleveland neighbourhoods are used for distance.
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

      {leads.length === 0 ? (
        <EmptyState title="No leads yet" action={<button className="btn primary" onClick={() => navigate('/leads')}>Import a CSV</button>}>
          Add a spreadsheet of Cleveland businesses on the Leads page. The site works without one, using the sample set.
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
              <strong>1. Send the email batch.</strong> <span className="small muted">One at a time, slow pace, 50 max.</span>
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
