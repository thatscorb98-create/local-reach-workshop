import { useState } from 'react';
import { addCallLog, setCallDone, setDoNotContact, markBounced, markReplied, todayISO } from '../lib/store';
import { useAppState } from '../lib/useStore';
import { profileScript, leadBackground, offersForProfile } from '../lib/callprofile';
import { leadEconomics, money } from '../lib/economics';
import { websiteLabel, scoreLead } from '../lib/scoring';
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
            attempt · {econ.channel === 'email' ? 'email first' : econ.channel === 'phone' ? 'phone only' : 'no usable contact'}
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
        {lead.email ? (
          <a className="btn" href={`mailto:${lead.email}`}>
            Email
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
            <Fact label="Email" value={lead.email ?? (lead.enrichment?.noEmailFound ? 'no email found' : 'not found yet')} source={contactSource} />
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
              <b>Reply:</b> {lead.repliedAt ? `yes, ${fmtDateTime(lead.repliedAt)}` : lead.email ? (lead.enrichment?.noEmailFound ? 'no email address found' : 'no reply recorded') : 'cannot email without an address'}
            </div>
            {lead.bouncedAt ? <div className="small" style={{ color: 'var(--bad)' }}>Bounced {fmtDateTime(lead.bouncedAt)}. No more email.</div> : null}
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
