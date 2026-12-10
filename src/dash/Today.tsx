// The owner's phone home. Every figure here is counted from the rows the page
// loaded from the lrw_ tables; nothing is estimated and a zero is a zero.
import type { ReactNode } from 'react';
import { dashConfig, money } from '../lib/dash/config';
import { callQueue, centsToDollars, moneyTotals } from '../lib/dash/model';
import { navigate } from '../lib/router';
import { AreaChart, FunnelRow, WeekBars, useCountUp, type Point } from './charts';
import type { DashData } from './useDashData';

function startOfWeek(offset = 0): Date {
  const now = new Date();
  const start = new Date(now);
  const day = (start.getDay() - dashConfig.calendar.weekStartsOn + 7) % 7;
  start.setDate(start.getDate() - day - offset * 7);
  start.setHours(0, 0, 0, 0);
  return start;
}

function dayKey(date: Date): string {
  return date.toLocaleDateString('en-CA');
}

function shortDay(date: Date): string {
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function Delta({ value, unit = '', moneyMode = false }: { value: number; unit?: string; moneyMode?: boolean }) {
  const up = value > 0;
  const flat = value === 0;
  const size = moneyMode ? money(centsToDollars(Math.abs(value))) : `${Math.abs(value)}${unit}`;
  return (
    <span className={`t-delta ${up ? 'up' : flat ? 'flat' : 'down'}`}>
      <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
        {flat ? (
          <path d="M1 5h8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        ) : (
          <path d={up ? 'M5 8.5V1.5M2 4.5 5 1.5l3 3' : 'M5 1.5v7M2 5.5 5 8.5l3-3'} stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" fill="none" />
        )}
      </svg>
      <span>{flat ? 'no change' : `${up ? '+' : '\u2212'}${size} vs last week`}</span>
    </span>
  );
}

function Kpi({ label, big, delta }: { label: string; big: string; delta: ReactNode }) {
  const shown = useCountUp(Number(big.replace(/[^0-9.-]/g, '')) || 0);
  const text = big.startsWith('$') ? money(shown) : String(Math.round(shown));
  return (
    <div className="t-tile">
      <div className="t-tile-label">{label}</div>
      <div className="t-tile-big">{text}</div>
      {delta}
    </div>
  );
}

export function Today({ data, signedInAs, onSignOut }: { data: DashData; signedInAs: string; onSignOut: () => void }) {
  const queue = callQueue(data.leads, data.calls, data.deals);
  const now = Date.now();
  const week = startOfWeek().getTime();
  const lastWeek = startOfWeek(1).getTime();
  const todayKey = dayKey(new Date());

  const wonAt = (from: number, to: number) =>
    data.deals.filter((deal) => deal.stage === 'won' && new Date(deal.at).getTime() >= from && new Date(deal.at).getTime() < to);
  const wonThisWeek = wonAt(week, now + 1);
  const wonLastWeek = wonAt(lastWeek, week);
  const wonCents = wonThisWeek.reduce((sum, deal) => sum + (Number(deal.amount_cents) || 0), 0);
  const wonLastCents = wonLastWeek.reduce((sum, deal) => sum + (Number(deal.amount_cents) || 0), 0);

  const sentThisWeek = data.sent.filter((row) => row.at && new Date(row.at).getTime() >= week);
  const sentLastWeek = data.sent.filter((row) => row.at && new Date(row.at).getTime() >= lastWeek && new Date(row.at).getTime() < week);
  const repliesThisWeek = data.replies.filter((row) => new Date(row.at).getTime() >= week);
  const repliesLastWeek = data.replies.filter((row) => new Date(row.at).getTime() >= lastWeek && new Date(row.at).getTime() < week);

  // The last 14 days, oldest first, counted from lrw_emails.
  const days: Point[] = [];
  for (let i = 13; i >= 0; i -= 1) {
    const day = new Date();
    day.setDate(day.getDate() - i);
    const key = dayKey(day);
    days.push({
      label: day.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' }),
      sub: shortDay(day),
      value: data.sent.filter((row) => row.at && dayKey(new Date(row.at)) === key).length,
    });
  }

  const contacted = data.leads.filter((lead) => lead.status === 'contacted' || lead.status === 'replied' || data.calls.some((call) => call.lead_id === lead.id)).length;
  const quotedDeals = data.deals.filter((deal) => deal.stage === 'quoted');
  const wonDeals = data.deals.filter((deal) => deal.stage === 'won');
  const lostDeals = data.deals.filter((deal) => deal.stage === 'lost');
  const funnel = [
    { label: 'Leads', count: data.leads.length },
    { label: 'Contacted', count: contacted },
    { label: 'Calls', count: data.calls.length },
    { label: 'Quoted', count: quotedDeals.length },
    { label: 'Won', count: wonDeals.length },
  ];
  const funnelMax = Math.max(1, ...funnel.map((row) => row.count));

  const closed = wonDeals.length + lostDeals.length;
  const winRate = closed ? Math.round((wonDeals.length / closed) * 100) : 0;

  const weeks = [3, 2, 1, 0].map((offset) => {
    const from = startOfWeek(offset).getTime();
    const to = offset === 0 ? now + 1 : startOfWeek(offset - 1).getTime();
    const inWeek = data.deals.filter((deal) => new Date(deal.at).getTime() >= from && new Date(deal.at).getTime() < to);
    const won = inWeek.filter((deal) => deal.stage === 'won').reduce((sum, deal) => sum + (Number(deal.amount_cents) || 0), 0);
    const quoted = inWeek.filter((deal) => deal.stage !== 'won' && deal.stage !== 'lost').reduce((sum, deal) => sum + (Number(deal.amount_cents) || 0), 0);
    return { label: shortDay(new Date(from)), won, quoted };
  });
  const weekMax = Math.max(1, ...weeks.map((row) => Math.max(row.won, row.quoted)));
  const totals = moneyTotals(data.deals);

  const sheet = queue.slice(0, 3);
  const emailsToday = data.sent.filter((row) => row.at && dayKey(new Date(row.at)) === todayKey).length;

  return (
    <div className="dash-shell t-today">
      <div className="t-intro">
        <div className="t-eyebrow">Overview</div>
        <h1 className="t-title">Today</h1>
        <p className="t-lede">
          {queue.length} calls ready · {emailsToday} emails sent today
        </p>
      </div>

      <div className="t-kpis">
        <Kpi
          label="Won this week"
          big={money(centsToDollars(wonCents))}
          delta={<Delta value={wonCents - wonLastCents} moneyMode />}
        />
        <Kpi
          label="Emails this week"
          big={String(sentThisWeek.length)}
          delta={<Delta value={sentThisWeek.length - sentLastWeek.length} />}
        />
        <Kpi
          label="Replies"
          big={String(repliesThisWeek.length)}
          delta={<Delta value={repliesThisWeek.length - repliesLastWeek.length} />}
        />
      </div>

      <section className="t-panel">
        <div className="t-panel-head">
          <div>
            <div className="t-panel-label">Send activity</div>
            <div className="t-panel-title">Last 14 days</div>
          </div>
          <div className="t-panel-note">{sentThisWeek.length} this week</div>
        </div>
        <AreaChart points={days} />
      </section>

      <section className="t-panel">
        <div className="t-panel-head">
          <div>
            <div className="t-panel-label">The path</div>
            <div className="t-panel-title">Leads to won</div>
          </div>
          <div className="t-panel-note">{data.leads.length} leads</div>
        </div>
        <div className="t-funnel">
          {funnel.map((row, i) => (
            <FunnelRow key={row.label} label={row.label} count={row.count} max={funnelMax} delay={i * 70} />
          ))}
        </div>
      </section>

      <section className="t-panel">
        <div className="t-panel-head">
          <div>
            <div className="t-panel-label">Money</div>
            <div className="t-panel-title">Won against quoted</div>
          </div>
          <div className="t-win">
            <span className="t-win-num">{winRate}%</span>
            <span className="t-win-label">win rate</span>
          </div>
        </div>
        <div className="t-weeks">
          <div className="t-weeks-grid" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
          {weeks.map((row, i) => (
            <WeekBars key={row.label} label={row.label} won={row.won} quoted={row.quoted} max={weekMax} delay={i * 70} />
          ))}
        </div>
        {weeks.every((row) => row.won === 0 && row.quoted === 0) ? (
          <p className="t-weeks-note">No deal in the last four weeks.</p>
        ) : null}
        <div className="t-legend">
          <span><i className="swatch won" />Won {money(centsToDollars(totals.won))}</span>
          <span><i className="swatch quoted" />Quoted {money(centsToDollars(totals.quoted))}</span>
        </div>
      </section>

      <section className="t-panel">
        <div className="t-panel-head">
          <div>
            <div className="t-panel-label">Call sheet</div>
            <div className="t-panel-title">Start with these</div>
          </div>
          <a className="t-panel-link" href="#/app/calls">All calls</a>
        </div>
        {sheet.length ? (
          <div className="t-sheet">
            {sheet.map((lead) => (
              <a key={lead.id} className="t-row" href={`#/app/lead/${lead.id}`}>
                <div className="t-row-main">
                  <div className="t-row-name">{lead.business}</div>
                  <div className="t-row-reason">{lead.reason}</div>
                </div>
                <div className="t-row-score">{lead.score}</div>
              </a>
            ))}
          </div>
        ) : (
          <p className="t-empty">No lead is ready for a call. Add leads from the desk.</p>
        )}
      </section>

      <div className="t-account">
        <div>
          <div className="t-account-label">Signed in as</div>
          <div className="t-account-mail">{signedInAs || 'not signed in'}</div>
        </div>
        <div className="t-account-actions">
          <button className="t-quiet" onClick={onSignOut}>Sign out</button>
          <button className="t-quiet" onClick={() => navigate('/today')}>Open the desk</button>
        </div>
      </div>
    </div>
  );
}
