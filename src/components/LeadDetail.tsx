import { useState } from 'react';
import type { Lead } from '../lib/types';
import { genericInbox, offerEvidence, scoreLead, websiteLabel } from '../lib/scoring';
import { addNote, setLeadStatus } from '../lib/store';
import { fmtDateTime, miles } from '../lib/format';
import { navigate } from '../lib/router';
import { BuildDeliverableModal } from './BuildDeliverableModal';
import { CopyButton, OfferChip, ScoreValue } from './ui';

export function LeadDetail({ lead, onClose }: { lead: Lead; onClose: () => void }) {
  const [building, setBuilding] = useState(false);
  const [note, setNote] = useState('');
  const result = scoreLead(lead);
  const offer = result.bestOffer;
  const builds = lead.builds ?? [];

  function saveNote() {
    if (!note.trim()) return;
    addNote(lead.id, note.trim());
    setNote('');
  }

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside className="drawer" role="dialog" aria-modal="true" aria-label={lead.business}>
        <div className="drawer-head">
          <div>
            <div className="row tight" style={{ marginBottom: 6 }}>
              <span className="chip">{lead.category}</span>
              {lead.source === 'sample' ? <span className="chip warn">Sample data</span> : <span className="chip">{lead.source}</span>}
            </div>
            <h2>{lead.business}</h2>
            <p className="small muted" style={{ marginTop: 3 }}>
              {lead.neighborhood} · {miles(lead.distanceMiles)} from base
            </p>
          </div>
          <div style={{ display: 'grid', gap: 8, justifyItems: 'end' }}>
            <button className="btn ghost" onClick={onClose} aria-label="Close">
              ✕
            </button>
            <ScoreValue score={result.score} band={result.band} />
          </div>
        </div>

        <div className="drawer-body">
          <section className="card" style={{ borderColor: 'var(--accent-line)', background: 'var(--accent-soft)' }}>
            <div className="row spread" style={{ alignItems: 'flex-start' }}>
              <div>
                <div className="eyebrow" style={{ color: 'var(--accent-ink)' }}>Best offer</div>
                <h3>
                  {offer.label} — {offer.priceLabel} {offer.priceNote}
                </h3>
              </div>
              <OfferChip offer={offer} />
            </div>
            <p style={{ fontSize: 12.8, marginTop: 7, color: '#6b3a28' }}>{offer.reason}</p>
            <div className="row" style={{ marginTop: 10 }}>
              <button className="btn primary sm" onClick={() => setBuilding(true)}>
                Build deliverable
              </button>
              {lead.email ? (
                <a className="btn sm" href={`mailto:${lead.email}?subject=${encodeURIComponent(`A quick note about ${lead.business}`)}`}>
                  Email
                </a>
              ) : null}
              {lead.phone ? (
                <a className="btn sm" href={`tel:${lead.phone}`}>
                  Call
                </a>
              ) : null}
            </div>
          </section>

          <section>
            <div className="section-label">Score breakdown</div>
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
          </section>

          <section>
            <div className="section-label">How to reach them</div>
            <div className="card tight stack-sm">
              <div className="row spread">
                <span className="small muted">Email</span>
                <span className="row tight">
                  <span className="mono">{lead.email ?? 'none found'}</span>
                  {lead.email ? <CopyButton text={lead.email} label="Copy" /> : null}
                </span>
              </div>
              {lead.email && genericInbox(lead.email) ? <span className="small" style={{ color: 'var(--warn)' }}>Generic inbox. Expect a slower reply.</span> : null}
              <div className="row spread">
                <span className="small muted">Phone</span>
                <span className="row tight">
                  <span className="mono">{lead.phone ?? 'none found'}</span>
                  {lead.phone ? <CopyButton text={lead.phone} label="Copy" /> : null}
                </span>
              </div>
              <div className="row spread">
                <span className="small muted">Website</span>
                <span className="small" style={{ textAlign: 'right' }}>
                  {websiteLabel(lead)}
                  {lead.website.url && lead.website.status !== 'broken' ? <span className="mono" style={{ display: 'block' }}>{lead.website.url}</span> : null}
                </span>
              </div>
              <div className="row spread">
                <span className="small muted">Address</span>
                <span className="small" style={{ textAlign: 'right' }}>{lead.address}</span>
              </div>
              <div className="row spread">
                <span className="small muted">Hours listed</span>
                <span className="small">{lead.hoursListed ? 'Yes' : 'No'}</span>
              </div>
              <div className="row spread">
                <span className="small muted">Social</span>
                <span className="small" style={{ textAlign: 'right' }}>
                  {lead.social.platforms.length ? `${lead.social.platforms.join(', ')} · last post ${lead.social.lastPostDays ?? '?'} days ago` : 'no profiles found'}
                </span>
              </div>
              <div className="row spread">
                <span className="small muted">Google</span>
                <span className="small" style={{ textAlign: 'right' }}>
                  {lead.google.rating.toFixed(1)} stars · {lead.google.reviews} reviews · {lead.google.photos} photos
                </span>
              </div>
            </div>
          </section>

          <section>
            <div className="section-label">Pipeline</div>
            <div className="row">
              <button className="btn sm" onClick={() => setLeadStatus(lead.id, 'new')} disabled={lead.status === 'new'}>
                New
              </button>
              <button className="btn sm" onClick={() => setLeadStatus(lead.id, 'contacted')} disabled={lead.status === 'contacted'}>
                Mark contacted
              </button>
              <button className="btn sm danger" onClick={() => setLeadStatus(lead.id, 'opted_out')} disabled={lead.status === 'opted_out'}>
                Do not contact
              </button>
            </div>
            <p className="small muted" style={{ marginTop: 6 }}>
              “Do not contact” and “contacted” leads never enter an email batch.
            </p>
          </section>

          <section>
            <div className="section-label">Notes</div>
            <div className="stack-sm">
              {lead.notes?.length ? (
                lead.notes
                  .slice()
                  .reverse()
                  .map((n) => (
                    <div key={n.id} className="card tight">
                      <div className="small muted">{fmtDateTime(n.at)}</div>
                      <p style={{ marginTop: 3, fontSize: 13 }}>{n.text}</p>
                    </div>
                  ))
              ) : (
                <p className="small muted">No notes yet.</p>
              )}
              <textarea className="textarea" placeholder="What you learned on the call" value={note} onChange={(e) => setNote(e.target.value)} />
              <button className="btn sm" onClick={saveNote} disabled={!note.trim()}>
                Add note
              </button>
            </div>
          </section>

          <section>
            <div className="section-label">Built previews</div>
            {builds.length ? (
              <div className="stack-sm">
                {builds
                  .slice()
                  .reverse()
                  .map((b) => (
                    <button
                      key={b.id}
                      className="lead-card"
                      onClick={() => {
                        onClose();
                        navigate(`/preview/${lead.id}/${b.id}`);
                      }}
                    >
                      <span>
                        <span className="lead-title">{b.kind === 'reviews' ? 'Review replies' : b.kind}</span>
                        <span className="lead-meta" style={{ display: 'block' }}>
                          built {fmtDateTime(b.at)}
                        </span>
                      </span>
                      <span className="small muted">Open ↗</span>
                    </button>
                  ))}
              </div>
            ) : (
              <p className="small muted">Nothing built yet. Use “Build deliverable” above.</p>
            )}
          </section>

          {lead.status !== 'new' ? (
            <div className="notice">
              <span>Status: <strong>{lead.status.replace('_', ' ')}</strong>{lead.contactedAt ? ` since ${fmtDateTime(lead.contactedAt)}` : ''}. This lead is held out of new batches.</span>
            </div>
          ) : null}

          {!offerEvidence(lead, offer.id) ? (
            <div className="notice bad">The offer rule does not match this lead’s data. Emails will be held.</div>
          ) : null}
        </div>
      </aside>
      {building ? <BuildDeliverableModal lead={lead} defaultKind={offer.id} onClose={() => setBuilding(false)} /> : null}
    </div>
  );
}
