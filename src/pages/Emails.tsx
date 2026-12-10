import { useEffect, useMemo, useRef, useState } from 'react';
import type { Lead } from '../lib/types';
import { emailConfig } from '../lib/scoring';
import { limitsConfig } from '../lib/rules';
import { emailsToCsv } from '../lib/emails';
import { emailRows } from '../lib/batches';
import { warmupStatus, budgetWarmup } from '../lib/warmup';
import { leadEconomics, emailCost, money } from '../lib/economics';
import { markSent, setEmailVariant, setLeadStatus, todayISO } from '../lib/store';
import { useAppState } from '../lib/useStore';
import { download, fmtDate } from '../lib/format';
import { getSenderStatus, sendEmail, type SenderStatus } from '../lib/sender';
import { navigate } from '../lib/router';
import { CopyButton, EmptyState, Notice } from '../components/ui';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const providerName = (provider: string | null | undefined): string =>
  provider === 'agentmail' ? 'AgentMail' : provider === 'smtp' ? 'SMTP' : provider === 'resend' ? 'Resend' : 'No provider';

export function EmailsPage() {
  const state = useAppState();
  const date = todayISO();
  const rows = useMemo(() => emailRows(state.leads, state.sent, date, state.emails), [state.leads, state.sent, date, state.emails]);
  const sentToday = state.sent.filter((s) => s.date === date).length;
  const warm = warmupStatus(state.sent, state.leads);
  const ready = rows.filter((r) => r.check.ok && r.draft && !r.sentAt);
  const held = rows.filter((r) => !r.check.ok);
  const followUps = rows.filter((r) => r.kind === 'follow-up').length;
  const [sender, setSender] = useState<SenderStatus | null>(null);
  const [sending, setSending] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number; current: string } | null>(null);
  const [failures, setFailures] = useState<{ to: string; error: string }[]>([]);
  const [onlyHeld, setOnlyHeld] = useState(false);
  const stopRef = useRef(false);

  useEffect(() => {
    void getSenderStatus().then(setSender);
  }, []);

  const delay = Math.max(5, emailConfig.daily.sendDelaySeconds);
  const capLeft = budgetWarmup(emailConfig.daily.emailCap, warm.remaining);
  const shortfall = Math.max(0, capLeft - ready.length);
  const canSend = Boolean(sender?.available) && ready.length > 0 && capLeft > 0 && !sending;
  const shown = onlyHeld ? held : rows;

  async function sendBatch() {
    if (!sender?.available || sending) return;
    const queue = ready.slice(0, capLeft);
    if (!queue.length) return;
    stopRef.current = false;
    setSending(true);
    setFailures([]);
    setProgress({ done: 0, total: queue.length, current: queue[0]?.lead.business ?? '' });

    for (let i = 0; i < queue.length; i++) {
      if (stopRef.current) break;
      const row = queue[i];
      const to = row.lead.email;
      if (!to || !row.check.ok || !row.draft) continue;
      setProgress({ done: i, total: queue.length, current: row.lead.business });
      const res = await sendEmail({ to, subject: row.draft.subject, text: row.draft.body, leadId: row.lead.id });
      if (res.ok) {
        markSent([
          {
            leadId: row.lead.id,
            date,
            at: new Date().toISOString(),
            provider: res.provider ?? sender.provider ?? 'unknown',
            id: res.id,
            kind: row.kind,
            subject: row.draft.subject,
            tokens: row.draft.modelTokens,
            costUsd: emailCost(row.draft.modelTokens),
            offerId: row.draft.offer.id,
            variant: row.draft.variant,
            subjectStyle: row.draft.subjectStyle,
            openingStyle: row.draft.openingStyle,
          },
        ]);
      } else {
        setFailures((f) => [...f, { to, error: res.error ?? 'Send failed' }]);
      }
      setProgress({ done: i + 1, total: queue.length, current: row.lead.business });
      if (i < queue.length - 1) await sleep(delay * 1000);
    }
    setSending(false);
    setProgress(null);
    void getSenderStatus().then(setSender);
  }

  function copyAll() {
    return ready
      .filter((r) => r.draft)
      .map((r) => `To: ${r.lead.email}\nSubject: ${r.draft!.subject}\n\n${r.draft!.body}`)
      .join('\n\n---\n\n');
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="eyebrow">Emails · {fmtDate(date)}</div>
          <h1>{rows.length} emails for today.</h1>
          <p className="sub">
            One first email per lead and at most one follow-up, filled from that lead’s facts. Every draft passes a strict check before it
            can send. Held drafts show the exact reason. Only verified addresses are in this queue.
          </p>
        </div>
        <div className="row">
          <span className="chip">{sentToday} / {warm.allowed} sent today</span>
          <span className={`chip ${warm.warm ? 'ok' : ''}`}>{warm.warm ? 'Warm' : warm.holding ? 'Holding' : `Warm-up ${warm.stage}`}</span>
          {followUps ? <span className="chip">{followUps} follow-up{followUps === 1 ? '' : 's'}</span> : null}
          {held.length ? <span className="chip bad">{held.length} held</span> : <span className="chip ok">All checks pass</span>}
        </div>
      </div>

      <div className="card" style={{ marginBottom: 12 }}>
        <div className="row spread">
          <div>
            <div className="eyebrow">Warm-up stage</div>
            <h3>
              {warm.allowed} sends allowed today · {warm.sentToday} used · {warm.remaining} left
            </h3>
            <p className="small" style={{ marginTop: 4 }}>
              {warm.note} Bounce or complaint: −{limitsConfig.warmup.bounceDrop} and a {limitsConfig.warmup.holdDays}-day pause. Once warm, a
              weekday keeps at least {limitsConfig.warmup.weekdayFloor}. The ramp lives in <span className="mono">config/limits.json</span>.
            </p>
            {shortfall > 0 ? (
              <p className="small" style={{ marginTop: 6, color: 'var(--warn)' }}>
                <strong>Verified-email shortfall:</strong> warm-up allows {capLeft}, but only {ready.length} verified address
                {ready.length === 1 ? '' : 'es'} are ready. It sends {ready.length} and keeps the bar. Unverified addresses never enter this
                queue.
              </p>
            ) : null}
          </div>
          <span className="chip outline">{warm.warm ? 'Warm' : `Step ${warm.stage}`}</span>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 12 }}>
        <div className="row spread" style={{ alignItems: 'flex-start' }}>
          <div style={{ flex: '1 1 320px' }}>
            <div className="eyebrow">Sending</div>
            <h3>
              {sender === null ? 'Checking the sender…' : sender.available ? `${providerName(sender.provider)} is ready` : 'No sending key yet'}
            </h3>
            <p className="small" style={{ marginTop: 4 }}>
              {sender?.available ? (
                <>
                  From {sender.from} · {delay}s between sends · {capLeft} left today. The batch sends one email at a time and never
                  repeats a business.
                </>
              ) : (
                <>
                  Sending needs a key. Put <span className="mono">AGENTMAIL_API_KEY</span> and <span className="mono">AGENTMAIL_INBOX_ID</span>{' '}
                  in <span className="mono">.env</span> (AgentMail wins), or Resend or SMTP settings, then run{' '}
                  <span className="mono">npm run send</span> and open the local address. Set <span className="mono">MAIL_FROM_EMAIL</span> to a
                  sender you control.
                </>
              )}
            </p>
            {sender && !sender.available ? (
              <pre className="script" style={{ marginTop: 8 }}>npm run send</pre>
            ) : null}
            {progress ? (
              <div style={{ marginTop: 10 }}>
                <div className="small">
                  Sending {progress.done} of {progress.total} · {progress.current}
                </div>
                <div className="meter" style={{ marginTop: 5, height: 6 }}>
                  <span style={{ width: `${Math.round((progress.done / Math.max(progress.total, 1)) * 100)}%` }} />
                </div>
              </div>
            ) : null}
            {failures.length ? (
              <div className="notice bad" style={{ marginTop: 10 }}>
                <div>
                  {failures.slice(0, 3).map((f) => (
                    <div key={f.to} className="small">
                      {f.to}: {f.error}
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            {sending ? (
              <button
                className="btn danger"
                onClick={() => {
                  stopRef.current = true;
                }}
              >
                Stop after this one
              </button>
            ) : (
              <button className="btn primary" disabled={!canSend} onClick={() => void sendBatch()}>
                Send today’s {Math.min(ready.length, capLeft)}
              </button>
            )}
            <CopyButton text={copyAll()} label="Copy all" small={false} />
            <button
              className="btn"
              onClick={() => download(`emails-${date}.csv`, emailsToCsv(rows), 'text/csv;charset=utf-8')}
              disabled={!rows.length}
            >
              Export CSV
            </button>
          </div>
        </div>
      </div>

      {!sender?.available ? (
        <Notice tone="warn">
          <span>
            <strong>Send is off.</strong> {sender?.missing?.length ? `Missing: ${sender.missing.join(', ')}. ` : ''}Drafts are ready and
            copyable now. To send from this page, use the local sender above. Nothing is ever sent to a replied, bounced, opted-out or
            do-not-contact lead, or to a lead with no verified email.
          </span>
        </Notice>
      ) : null}

      <div className="row spread" style={{ margin: '14px 0 8px' }}>
        <div className="row tight">
          <button className={`queue-chip ${!onlyHeld ? 'active' : ''}`} onClick={() => setOnlyHeld(false)}>
            All {rows.length}
          </button>
          <button className={`queue-chip ${onlyHeld ? 'active' : ''}`} onClick={() => setOnlyHeld(true)}>
            Held {held.length}
          </button>
        </div>
        <span className="small muted">Checks run on every draft, every time.</span>
      </div>

      {shown.length === 0 ? (
        <EmptyState title={onlyHeld ? 'No held emails' : state.leads.length ? 'No emails in today’s batch' : 'No leads loaded yet'}>
          {onlyHeld
            ? 'Every draft passes the check. Nothing is waiting on a fix.'
            : state.leads.length
              ? 'No lead has a verified email that is ready today. Call or use the contact form. Run the finder again or import new leads.'
              : 'Run npm run find:leads or import a CSV on the Leads page. No email is invented when there is no lead.'}
        </EmptyState>
      ) : (
        <div className="stack">
          {shown.map((row) => (
            <div key={row.lead.id} className="email-card" style={!row.check.ok ? { borderColor: 'var(--bad)' } : undefined}>
              <div className="email-head">
                <div>
                  <div className="email-subject">{row.draft?.subject ?? `No draft for ${row.lead.business}`}</div>
                  <div className="small muted" style={{ marginTop: 2 }}>
                    {row.lead.business} · <span className="mono">{row.lead.email}</span>
                    {row.draft ? <> · {row.draft.offer.label} {row.draft.offer.priceLabel}</> : null}
                    {row.kind === 'follow-up' ? ' · follow-up' : ''}
                  </div>
                </div>
                <div className="row tight" style={{ justifyContent: 'flex-end' }}>
                  {row.sentAt ? <span className="chip ok">Sent</span> : row.check.ok ? <span className="chip">Ready</span> : <span className="chip bad">Held</span>}
                  {row.draft ? <span className="chip outline">Draft {String.fromCharCode(65 + row.draft.variant)}</span> : null}
                </div>
              </div>
              {!row.check.ok ? (
                <div style={{ padding: '11px 13px', background: 'var(--bad-soft)', borderBottom: '1px solid var(--line)' }}>
                  <div className="small" style={{ fontWeight: 620, color: 'var(--bad)', marginBottom: 4 }}>
                    Held — fix these first
                  </div>
                  <ul className="fail-list">
                    {row.check.failures.map((f) => (
                      <li key={f}>{f}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {row.draft ? <div className="email-body">{row.draft.body}</div> : null}
              <div className="email-foot">
                <div className="facts">
                  {row.draft?.facts.slice(0, 5).map((f) => (
                    <span className="fact" key={f.label}>
                      <b>{f.label}:</b> {f.value.length > 74 ? `${f.value.slice(0, 74)}…` : f.value}
                    </span>
                  ))}
                </div>
                <div className="row tight">
                  <span className="small muted">{row.check.words} words</span>
                  <span className="small muted">
                    {row.draft?.modelTokens ?? 0} tokens · cost {money(emailCost(row.draft?.modelTokens ?? 0))} · profit{' '}
                    {money(leadEconomics(row.lead, row.draft?.offer ?? undefined).expectedProfitLocal, row.lead.currency ?? 'USD')}
                  </span>
                  {row.draft ? <CopyButton text={`${row.draft.subject}\n\n${row.draft.body}`} label="Copy" /> : null}
                  {row.draft && row.kind === 'first' ? (
                    <button className="btn sm" onClick={() => setEmailVariant(row.lead.id, row.draft!.variant + 1)}>
                      Regenerate
                    </button>
                  ) : null}
                  <button className="btn sm" onClick={() => setLeadStatus(row.lead.id, 'new')} disabled={row.lead.status === 'new'}>
                    Reset to new
                  </button>
                  <button className="btn sm ghost" onClick={() => navigate(`/leads/${row.lead.id}`)}>
                    Lead ↗
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <p className="small muted" style={{ marginTop: 20 }}>
        The site sends nothing on page load. A batch sends only when you press the button or cron runs{' '}
        <span className="mono">npm run send:batch</span>. Follow-ups go out once, {emailConfig.daily.followUpAfterDays} days after the first
        email, never more than two emails to one business. An unverified address is never sent by this page.
      </p>
    </div>
  );
}

export function emailStatusFor(lead: Lead, sentToday: string[]): string {
  if (lead.status === 'opted_out' || lead.doNotContact) return 'opted out';
  if (lead.status === 'replied') return 'replied';
  if (lead.status === 'bounced') return 'bounced';
  if (lead.status === 'contacted') return 'contacted';
  if (sentToday.includes(lead.id)) return 'sent today';
  return lead.email ? 'ready' : 'no email';
}
