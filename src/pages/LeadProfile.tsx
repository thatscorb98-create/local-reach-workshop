import { useState } from 'react';
import { addCallLog, addFormLog, markReplyAnswered, setCallDone, setDoNotContact, markBounced, markReplied, todayISO } from '../lib/store';
import { useAppState } from '../lib/useStore';
import { profileScript, leadBackground, offersForProfile } from '../lib/callprofile';
import { leadEconomics, money } from '../lib/economics';
import { websiteLabel, scoreLead } from '../lib/scoring';
import { rankChannels, buildFormMessage, emailNote, bestChannel } from '../lib/channels';
import { replyFlags } from '../lib/replies';
import { emailsDueLabel } from '../lib/outreach';
import { fmtDateTime } from '../lib/format';
import { navigate } from '../lib/router';
import { BuildDeliverableModal } from '../components/BuildDeliverableModal';
import { CopyButton, EmptyState, ScoreValue } from '../components/ui';
import type { Lead } from '../lib/types';

function SourceLink({ url, label = 'source' }: { url?: string; label?: string }) {
  if (!url) return <span className="small muted">no source link</span>;
  return (
    <a className="small source-link" href={url} target="_blank" rel="noreferrer">
      {label} ↗
    </a>
  );
}

export function LeadProfilePage({ leadId }: { leadId: string }) {
  const state = useAppState();
  const [building, setBuilding] = useState<Lead | null>(null);
  const [outcome, setOutcome] = useState('no answer');
  const [note, setNote] = useState('');
  const [nextStep, setNextStep] = useState('');
  const [saved, setSaved] = useState(false);
  const lead = state.leads.find((l) => l.id === leadId);

  if (!lead) {
    return (
      <div className="page">
        <EmptyState title="Lead not found">
          <button className="btn" onClick={() => navigate('/leads')}>
            Back to leads
          </button>
        </EmptyState>
      </div>
    );
  }

  const result = scoreLead(lead);
  const offer = result.bestOffer;
  const script = profileScript(lead);
  const background = leadBackground(lead, state.leads);
  const offers = offersForProfile(lead);
  const econ = leadEconomics(lead, offer);
  const sent = state.sent.filter((s) => s.leadId === lead.id);
  const channels = rankChannels(lead);
  const best = bestChannel(lead);
  const formMessage = buildFormMessage(lead, offer);
  const formLog = state.formLog[lead.id] ?? [];
  const replies = lead.replies ?? [];
  const manualLines = formLog.map((f) => JSON.stringify({ at: f.at, leadId: lead.id, channel: f.channel, note: f.note })).join('\n');
  const calls = state.callLog[lead.id] ?? [];
  const todayNotes = state.calls[todayISO()]?.notes?.[lead.id];
  const siteSource = lead.website.url ?? lead.sources[0]?.url;
  const contactSource = lead.enrichment?.pages.find((p) => p.kind !== 'site')?.url ?? lead.enrichment?.pages[0]?.url ?? lead.sources[0]?.url;

  function saveCall(e: React.FormEvent) {
    e.preventDefault();
    if (!note.trim() && !nextStep.trim() && outcome === 'no answer') return;
    addCallLog(lead!.id, { at: new Date().toISOString(), outcome, note: note.trim(), next: nextStep.trim() });
    setCallDone(todayISO(), lead!.id, true);
    setNote('');
    setNextStep('');
    setSaved(true);
    setTimeout(() => setSaved(false), 1600);
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="eyebrow">
            Lead profile · {lead.category} · {lead.neighborhood}
            {lead.countryCode ? `, ${lead.countryCode}` : ''}
          </div>
          <h1>{lead.business}</h1>
          <p className="sub">
            {offer.label} fit · {offer.priceLabel} {offer.priceNote} · expected profit {money(econ.expectedProfitLocal, offer.currency)} per contact
            attempt · best channel: {best?.label ?? 'none yet'}{best ? ` (${best.value})` : ''}
          </p>
        </div>
        <div className="row" style={{ alignItems: 'flex-start' }}>
          <ScoreValue score={result.score} band={result.band} />
          <button className="btn sm" onClick={() => navigate('/calls')}>
            Back to sheet
          </button>
        </div>
      </div>

      <div className="row tight" style={{ marginBottom: 12 }}>
        {lead.phone ? (
          <a className="btn primary" href={`tel:${lead.phone}`}>
            Call {lead.phone}
          </a>
        ) : null}
        {lead.email && lead.emailStatus === 'verified' ? (
          <a className="btn" href={`mailto:${lead.email}`}>
            Email
          </a>
        ) : null}
        {lead.contactForm?.url ? (
          <a className="btn" href={lead.contactForm.url} target="_blank" rel="noreferrer">
            Contact form
          </a>
        ) : null}
        {lead.socialPage?.url ? (
          <a className="btn" href={lead.socialPage.url} target="_blank" rel="noreferrer">
            {lead.socialPage.platform}
          </a>
        ) : null}
        <button className="btn" onClick={() => setBuilding(lead)}>
          Build preview
        </button>
        <button className={`btn sm ${lead.status === 'replied' ? 'primary' : ''}`} onClick={() => markReplied(lead.id)}>
          Mark replied
        </button>
        <button className="btn sm" onClick={() => markBounced(lead.id)}>
          Bounced
        </button>
        <button className="btn sm danger" onClick={() => setDoNotContact(lead.id, true)}>
          Do not contact
        </button>
      </div>

      <div className="profile-grid">
        <section>
          <div className="section-label">Business facts</div>
          <div className="card tight stack-sm">
            <Fact label="Website" value={`${websiteLabel(lead)}${lead.website.url ? ` — ${lead.website.url}` : ''}`} source={siteSource} />
            <Fact label="Phone" value={lead.phone ?? 'none found'} source={contactSource} />
            <Fact
              label="Email"
              value={`${lead.email ?? 'no email found'}${lead.email ? ` · ${lead.emailStatus ?? 'unverified'} — ${emailNote(lead)}` : ` — ${emailNote(lead)}`}`}
              source={lead.emailSource ?? contactSource}
            />
            <Fact label="Contact form" value={lead.contactForm?.url ?? 'no form found'} source={lead.contactForm?.url ?? contactSource} />
            <Fact label="Social page" value={lead.socialPage ? `${lead.socialPage.platform} — ${lead.socialPage.url}` : 'none found'} source={lead.socialPage?.url ?? contactSource} />
            <Fact label="Address" value={lead.address ?? 'not in the source'} source={contactSource} />
            <Fact label="Hours" value={lead.hoursListed === true ? lead.enrichment?.hours ?? 'listed on the site' : 'not in the source'} source={contactSource} />
            <Fact
              label="Google"
              value={[
                typeof lead.google.rating === 'number' ? `${lead.google.rating.toFixed(1)} stars` : 'rating unknown',
                typeof lead.google.reviews === 'number' ? `${lead.google.reviews} reviews` : 'review count unknown',
                typeof lead.google.unansweredReviews === 'number' ? `${lead.google.unansweredReviews} unanswered` : null,
              ]
                .filter(Boolean)
                .join(' · ')}
              source={lead.sources[0]?.url}
            />
            <Fact label="Opened" value={lead.openedAt ?? 'not in the source'} source={lead.sources[0]?.url} />
            <Fact label="Country" value={`${lead.country ?? 'unknown'} · ${lead.currency ?? 'USD'}`} />
            {lead.enrichment?.pages.length ? (
              <div className="small muted pages-line">
                Pages read:{' '}
                {lead.enrichment.pages.map((p) => (
                  <span key={p.url} className="page-chip">
                    {p.kind} {p.status ?? 'no status'} · {fmtDateTime(p.fetchedAt)}
                  </span>
                ))}
              </div>
            ) : null}
            <div className="small muted">
              Sources:{' '}
              {lead.sources.map((s) => (
                <a key={s.url} href={s.url} target="_blank" rel="noreferrer" className="source-link">
                  {s.title ?? s.url} ↗
                </a>
              ))}
            </div>
          </div>

          <div className="section-label">Background before the call</div>
          <div className="card tight stack-sm">
            <div className="small">
              <b>What they sell:</b> {background.sells} in {background.area}
              {lead.country ? `, ${lead.country}` : ''}.
            </div>
            <div className="small">
              <b>Reputation:</b>{' '}
              {background.rating !== undefined ? `${background.rating.toFixed(1)} stars` : 'no rating in the source'} from{' '}
              {background.reviews !== undefined ? `${background.reviews} reviews` : 'an unknown number of reviews'}.
            </div>
            <div className="small">
              <b>Opened:</b> {background.openedAt ?? 'not in the source'}.
            </div>
            <div className="small">
              <b>Competing in the same search:</b>{' '}
              {background.competitors.length
                ? background.competitors.map((c) => `${c.business} (${c.score})`).join(', ')
                : 'no other lead in this category and country yet.'}
            </div>
            <div className="small">
              <b>Worth knowing:</b> {background.oddities.length ? background.oddities.join(' ') : 'nothing odd in the source data.'}
            </div>
          </div>
        </section>

        <section>
          <div className="section-label">Score, signal by signal</div>
          <div className="card tight">
            {result.signals.map((s) => (
              <div className="signal" key={s.id}>
                <div>
                  <div className="signal-name">{s.label}</div>
                  <div className="meter" style={{ maxWidth: 220 }}>
                    <span style={{ width: `${Math.round(s.value * 100)}%` }} />
                  </div>
                </div>
                <div className="signal-points">
                  {s.points.toFixed(1)}
                  <span className="small muted" style={{ fontWeight: 400 }}> / {s.weight}</span>
                </div>
                <div className="signal-sub">
                  <span>value {Math.round(s.value * 100)}%</span>
                  <span>weight {s.weight}</span>
                </div>
                <div className="signal-why">{s.why}</div>
              </div>
            ))}
          </div>

          <div className="section-label">Offers ranked for this business</div>
          <div className="card tight stack-sm">
            {offers.map((row) => (
              <div key={row.offer.id} className="offer-rank">
                <div className="row spread">
                  <span>
                    <span className="rank-num">#{row.rank}</span> <b>{row.offer.label}</b>{' '}
                    <span className="small muted">
                      list {row.offer.priceLabel} · floor {money(row.offer.floor, row.offer.currency)}
                    </span>
                  </span>
                  {row.offer.id === offer.id ? <span className="chip ok">Best</span> : null}
                </div>
                <div className="signal-why">{row.reason}</div>
              </div>
            ))}
          </div>
        </section>

        <section>
          <div className="section-label">The call script</div>
          <div className="card tight stack-sm">
            <div>
              <b className="small">Opening line</b>
              <p className="script-line">{script.opening}</p>
            </div>
            <div>
              <b className="small">Three questions</b>
              <ol className="script-list">
                {script.questions.map((q) => (
                  <li key={q}>{q}</li>
                ))}
              </ol>
            </div>
            <div>
              <b className="small">Price line</b>
              <p className="script-line">{script.priceLine}</p>
            </div>
            <div>
              <b className="small">Two objections, answered</b>
              {script.objections.map((o) => (
                <div key={o.q} className="objection">
                  <div className="small"><b>“{o.q}”</b></div>
                  <div className="small muted">{o.a}</div>
                </div>
              ))}
            </div>
            <div>
              <b className="small">Close</b>
              <p className="script-line">{script.close}</p>
            </div>
            <CopyButton text={[script.opening, ...script.questions.map((q, i) => `${i + 1}. ${q}`), script.priceLine, ...script.objections.map((o) => `“${o.q}” — ${o.a}`), script.close].join('\n\n')} label="Copy full script" small={false} />
          </div>

          <div className="section-label">Channels, best first</div>
          <div className="card tight stack-sm">
            {channels.length ? (
              channels.map((c) => (
                <div key={c.channel} className="channel-row">
                  <div className="row spread">
                    <span>
                      {c.channel === best?.channel ? <span className="chip ok">Best</span> : <span className="chip">{c.label}</span>}{' '}
                      <span className="mono small">{c.value}</span>
                    </span>
                    {c.channel === 'form' ? (
                      <a className="btn sm" href={c.value} target="_blank" rel="noreferrer">
                        Open form
                      </a>
                    ) : c.channel === 'social' ? (
                      <a className="btn sm" href={c.value} target="_blank" rel="noreferrer">
                        Open page
                      </a>
                    ) : c.channel === 'call' ? (
                      <a className="btn sm" href={`tel:${c.value}`}>
                        Call
                      </a>
                    ) : (
                      <a className="btn sm" href={`mailto:${c.value}`}>
                        Email
                      </a>
                    )}
                  </div>
                  <div className="signal-why">{c.reason}</div>
                </div>
              ))
            ) : (
              <span className="small muted">No usable channel yet. Run enrichment, or call the listed number.</span>
            )}
            {lead.contactForm?.url ? (
              <div style={{ borderTop: '1px solid var(--line)', paddingTop: 10 }}>
                <div className="row spread">
                  <b className="small">Form message, ready to paste</b>
                  <CopyButton text={formMessage} label="Copy message" />
                </div>
                <pre className="script" style={{ marginTop: 8 }}>{formMessage}</pre>
                <div className="row tight" style={{ marginTop: 8 }}>
                  <button className="btn sm" onClick={() => addFormLog(lead.id, { at: new Date().toISOString(), channel: 'form', note: 'Form message sent by hand' })}>
                    Mark form sent
                  </button>
                  <span className="small muted">No automatic form submission. The log keeps the time.</span>
                </div>
              </div>
            ) : null}
            {lead.socialPage?.url ? (
              <div className="row tight">
                <button className="btn sm" onClick={() => addFormLog(lead.id, { at: new Date().toISOString(), channel: 'social', note: `Message sent on ${lead.socialPage!.platform}` })}>
                  Mark {lead.socialPage.platform} message sent
                </button>
              </div>
            ) : null}
            {formLog.length ? (
              <div className="small muted">
                Manual sends:{' '}
                {formLog.map((f, i) => (
                  <span key={`${f.at}-${i}`}>
                    {f.channel} · {fmtDateTime(f.at)}{i < formLog.length - 1 ? '; ' : ''}
                  </span>
                ))}
                <div className="row tight" style={{ marginTop: 6 }}>
                  <CopyButton text={manualLines} label="Copy log lines" />
                  <span className="small muted">Paste into data/manual-sends.jsonl so npm run report counts form and social sends.</span>
                </div>
              </div>
            ) : null}
          </div>

          <div className="section-label">Email history</div>
          <div className="card tight stack-sm">
            {sent.length ? (
              sent.map((s) => (
                <div className="small" key={`${s.at}-${s.kind}`}>
                  <b>{s.kind === 'follow-up' ? 'Follow-up' : 'First email'}</b> · {fmtDateTime(s.at)} · {s.provider}
                  {s.subject ? ` · “${s.subject}”` : ''}
                  {s.tokens !== undefined ? ` · ${s.tokens} model tokens` : ''}
                </div>
              ))
            ) : (
              <span className="small muted">No email sent yet.</span>
            )}
            {sent.length ? <span className="small muted">{emailsDueLabel(lead)}. Sends used: {sent.length} of 2.</span> : null}
            <div className="small">
              <b>Reply:</b> {lead.repliedAt ? `yes, ${fmtDateTime(lead.repliedAt)}` : lead.emailStatus === 'verified' ? 'no reply recorded' : 'no verified email, so no email was sent'}
            </div>
            {lead.bouncedAt ? <div className="small" style={{ color: 'var(--bad)' }}>Bounced {fmtDateTime(lead.bouncedAt)}. No more email.</div> : null}
          </div>

          <div className="section-label">Replies</div>
          <div className="card tight stack-sm">
            {replies.length ? (
              replies
                .slice()
                .reverse()
                .map((r) => (
                  <div key={`${r.at}-${r.from}`} className="stack-sm" style={{ borderBottom: '1px solid var(--line)', paddingBottom: 10 }}>
                    <div className="row spread">
                      <span className="small">
                        <b>{r.from}</b> · {fmtDateTime(r.at)}
                      </span>
                      <span className={`chip ${r.asksPrice || r.asksCall ? 'ok' : ''}`}>{replyFlags(r)}</span>
                    </div>
                    {r.subject ? <span className="small muted">{r.subject}</span> : null}
                    <p className="small" style={{ whiteSpace: 'pre-wrap' }}>{r.text.slice(0, 600)}{r.text.length > 600 ? '…' : ''}</p>
                    <div className="row spread">
                      <b className="small">Draft answer, ready to send yourself</b>
                      <CopyButton text={r.draft} label="Copy answer" />
                    </div>
                    <pre className="script">{r.draft}</pre>
                    <div className="row tight">
                      <button className="btn sm" onClick={() => markReplyAnswered(lead.id, r.at)} disabled={Boolean(r.answeredAt)}>
                        {r.answeredAt ? `Answered ${fmtDateTime(r.answeredAt)}` : 'Mark answered'}
                      </button>
                      <span className="small muted">Nothing is sent from here.</span>
                    </div>
                  </div>
                ))
            ) : (
              <span className="small muted">No replies saved yet. <span className="mono">npm run sync:inbox</span> saves each reply, flags price and call asks, and drafts an answer.</span>
            )}
          </div>

          <div className="section-label">Call log</div>
          <div className="card tight stack-sm">
            {calls.length ? (
              calls
                .slice()
                .reverse()
                .map((c, i) => (
                  <div className="small call-log-row" key={`${c.at}-${i}`}>
                    <b>{fmtDateTime(c.at)}</b> · {c.outcome}
                    {c.note ? ` — ${c.note}` : ''}
                    {c.next ? ` · next: ${c.next}` : ''}
                  </div>
                ))
            ) : (
              <span className="small muted">No calls logged yet.</span>
            )}
            {todayNotes ? <span className="small muted">Sheet note today: {todayNotes}</span> : null}
            <form className="stack-sm" onSubmit={saveCall}>
              <div className="row tight">
                <select className="select" value={outcome} onChange={(e) => setOutcome(e.target.value)} aria-label="Outcome">
                  <option>no answer</option>
                  <option>spoke — interested</option>
                  <option>spoke — not now</option>
                  <option>spoke — no</option>
                  <option>left voicemail</option>
                  <option>wrong number</option>
                </select>
                <input className="input" placeholder="Note" value={note} onChange={(e) => setNote(e.target.value)} />
                <input className="input" placeholder="Next step" value={nextStep} onChange={(e) => setNextStep(e.target.value)} />
                <button className="btn primary sm" type="submit">
                  {saved ? 'Saved' : 'Log call'}
                </button>
              </div>
              <span className="small muted">Logging a call also ticks it on today’s sheet. One place for notes, outcome and next step.</span>
            </form>
          </div>
        </section>
      </div>

      {building ? <BuildDeliverableModal lead={building} onClose={() => setBuilding(null)} /> : null}
    </div>
  );
}

function Fact({ label, value, source }: { label: string; value: string; source?: string }) {
  return (
    <div className="fact-row">
      <span className="small muted">{label}</span>
      <span className="small">
        {value} {source ? <SourceLink url={source} label="where" /> : null}
      </span>
    </div>
  );
}
