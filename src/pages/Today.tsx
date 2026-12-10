import { emailConfig, scoreLead } from '../lib/scoring';
import { useEffect } from 'react';
import { emailRows } from '../lib/batches';
import { buildSheet } from '../lib/callsheet';
import { rankByProfit, totalExpectedProfit, money } from '../lib/economics';
import { warmupStatus } from '../lib/warmup';
import { experimentsForSite } from '../lib/experiments';
import { rulesConfig } from '../lib/rules';
import { setSheet, todayISO } from '../lib/store';
import { dailyPlan } from '../lib/channels';
import { useAppState } from '../lib/useStore';
import { fmtDate } from '../lib/format';
import { navigate } from '../lib/router';
import { LeadCard } from '../components/LeadCard';
import { EmptyState, Notice, Stat } from '../components/ui';

export function TodayPage() {
  const state = useAppState();
  const date = todayISO();
  const emails = emailRows(state.leads, state.sent, date, state.emails);
  const sentToday = state.sent.filter((s) => s.date === date).length;
  const ready = emails.filter((e) => e.check.ok).length;
  const held = emails.length - ready;
  const followUps = emails.filter((e) => e.kind === 'follow-up').length;
  const sheet = buildSheet(state.leads, date, state.sheets[date]);
  const saved = state.sheets[date];
  useEffect(() => {
    if (!saved || JSON.stringify(saved) !== JSON.stringify(sheet)) setSheet(date, sheet);
  }, [date, saved, sheet]);
  const warm = warmupStatus(state.sent, state.leads);
  const experiments = experimentsForSite(state);

  const ranked = rankByProfit(state.leads).filter(
    ({ lead, result }) =>
      result.score >= rulesConfig.economics.needGate &&
      !lead.doNotContact &&
      lead.status !== 'opted_out' &&
      lead.status !== 'replied' &&
      lead.status !== 'bounced',
  );
  const pipeline = ranked.slice(0, 50);
  const expected = totalExpectedProfit(pipeline);
  const cost = pipeline.reduce((sum, r) => sum + r.economics.costUsd, 0);
  const perLead = pipeline.length ? expected / pipeline.length : 0;
  const costPerLead = pipeline.length ? cost / pipeline.length : 0;
  const plan = dailyPlan(state.leads);
  const top = plan.rows.slice(0, 8);
  const first = ranked[0];

  const next = (() => {
    if (!state.leads.length) return 'Load real leads first: run the finder and the enricher, or import a CSV.';
    if (warm.holding) return `Sending is paused: ${warm.note} Use the time for calls.`;
    if (sentToday === 0) return `Send today’s ${Math.min(ready, warm.remaining)} emails, then make ${sheet.slots.length} calls. Start with ${first?.lead.business ?? 'the top lead'}.`;
    if (ready > 0 && sentToday < warm.remaining) return `${ready} emails are still ready. Finish the batch, then call ${first?.lead.business ?? 'your top lead'}.`;
    if (first) return `Emails are done. Call ${first.lead.business} first — ${first.result.score} score, ${first.result.bestOffer.label} fit, ${money(first.economics.expectedProfitLocal, first.result.bestOffer.currency)} expected profit.`;
    return 'No lead passes the 50-point gate yet. Run the finder and the enricher again.';
  })();

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="eyebrow">Today · {fmtDate(date)}</div>
          <h1>Your desk for {fmtDate(date).split(',')[0]}.</h1>
          <p className="sub">
            {ranked.length} leads pass the need gate · {emails.length} emails built · {sheet.slots.length} calls on the fixed sheet. Today’s plan:{' '}
            <strong>{plan.label}</strong>. Each lead is worked through the best channel it has.
          </p>
        </div>
        <div className="row">
          <span className="chip">{warm.allowed} sends allowed today</span>
          <span className="chip">{emailConfig.daily.followUpAfterDays}-day follow-up</span>
          <span className={`chip ${warm.warm ? 'ok' : ''}`}>{warm.warm ? 'Warm' : warm.holding ? 'Holding' : `Warm-up ${warm.stage}`}</span>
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
            This desk has no businesses in it and never falls back to made-up rows. Run <span className="mono">npm run find:leads</span>, then{' '}
            <span className="mono">npm run enrich</span> to fill contacts, or import a spreadsheet on the Leads page.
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
        <Stat value={money(expected)} label="Expected profit" foot={`next ${pipeline.length} leads, after cost`} />
        <Stat value={money(0)} label="Revenue" foot="no paid invoices recorded in this browser" />
        <Stat value={money(costPerLead, 'USD')} label="Cost per lead" foot="email + model tokens (0)" />
        <Stat value={money(perLead)} label="Profit per lead" foot={`${sentToday}/${warm.allowed} emails sent today`} />
      </div>

      <Notice>
        <span>
          Expected profit = P(contact) × P(reply) × P(close) × deal value (list price + usual upsell) − cost to reach. The model lives in{' '}
          <span className="mono">config/rules.json</span>. A need score of 50 or more is only the gate; it does not set the order. Follow-ups
          go out once, {emailConfig.daily.followUpAfterDays} days after the first email.
        </span>
      </Notice>

      <div className="card" style={{ marginTop: 14 }}>
        <div className="row spread">
          <div>
            <div className="eyebrow">What changed and why</div>
            <h3>One changer at a time.</h3>
          </div>
          <span className="chip">
            {experiments.total} sends · {experiments.ready} bucket{experiments.ready === 1 ? '' : 's'} ready
          </span>
        </div>
        {experiments.log.length ? (
          <div className="stack-sm" style={{ marginTop: 8 }}>
            {experiments.log
              .slice(-5)
              .reverse()
              .map((entry, i) => (
                <div className="small swap-line" key={`${entry.at}-${i}`}>
                  {entry.bucket}: {entry.from ?? 'none'} → <b>{entry.to}</b> ({Math.round(entry.before * 100)}% →{' '}
                  {Math.round(entry.after * 100)}% reply, {entry.sends} sends). {entry.reason}
                </div>
              ))}
          </div>
        ) : (
          <p className="small muted" style={{ marginTop: 6 }}>
            No change yet. A bucket needs {rulesConfig.learning.minSendsPerBucket} sends before it can promote a winner. Prices and floors
            never change. Run <span className="mono">npm run learn</span> weekly.
          </p>
        )}
      </div>

      <div className="row spread" style={{ margin: '20px 0 10px' }}>
        <div>
          <div className="eyebrow">Best profit first</div>
          <h2>Today’s strongest leads</h2>
        </div>
        <button className="btn sm" onClick={() => navigate('/leads')}>
          All leads
        </button>
      </div>

      {top.length === 0 ? (
        <EmptyState title={state.leads.length ? 'No lead passes the need gate' : 'No leads loaded yet'}>
          {state.leads.length
            ? 'Every lead is below the gate, replied, bounced, opted out, or held out. Run the finder and the enricher again.'
            : 'Run npm run find:leads, then npm run enrich. The app never invents a lead.'}
        </EmptyState>
      ) : (
        <div className="lead-grid">
          {top.map(({ lead }) => (
            <LeadCard key={lead.id} lead={lead} />
          ))}
        </div>
      )}

      <div className="card" style={{ marginTop: 18 }}>
        <div className="eyebrow">The day, in order</div>
        <div className="row spread" style={{ marginTop: 8 }}>
          <span>
            <strong>0. Today’s plan.</strong>{' '}
            <span className="small muted">call {plan.counts.call} · form {plan.counts.form} · email {plan.counts.email} · social {plan.counts.social} — each lead on its best channel.</span>
          </span>
          <span className="chip">{plan.label}</span>
        </div>
        <div className="divider" style={{ margin: '2px 0' }} />
        <div className="stack-sm" style={{ marginTop: 8 }}>
          <div className="row spread">
            <span>
              <strong>1. Send the email batch.</strong>{' '}
              <span className="small muted">
                Warm-up allows {warm.allowed} today, {emailConfig.daily.emailCap} max, {followUps ? `${followUps} follow-up${followUps === 1 ? '' : 's'} due` : 'first emails first'}.
              </span>
            </span>
            <button className="btn sm" onClick={() => navigate('/emails')}>
              {sentToday ? `${sentToday} sent` : 'Go to emails'}
            </button>
          </div>
          <div className="divider" style={{ margin: '2px 0' }} />
          <div className="row spread">
            <span>
              <strong>2. Make the {sheet.slots.length} calls.</strong> <span className="small muted">The sheet is fixed at {sheet.slots.length}; extras wait in the queue.</span>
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
        <p className="small muted" style={{ marginTop: 10 }}>
          Warm-up: {warm.note} {sheet.short ? 'The call sheet is short today.' : ''}
        </p>
      </div>
    </div>
  );
}
