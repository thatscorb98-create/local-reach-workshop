import { useState } from 'react';
import type { Lead, OfferId } from '../lib/types';
import { offerDef, offersConfig, scoreLead } from '../lib/scoring';
import { priceLabelFor } from '../lib/rules';
import { addBuild } from '../lib/store';
import { navigate } from '../lib/router';
import { Field, Modal } from './ui';

export function BuildDeliverableModal({ lead, defaultKind, onClose }: { lead: Lead; defaultKind?: OfferId; onClose: () => void }) {
  const best = scoreLead(lead).bestOffer;
  const [kind, setKind] = useState<OfferId>(defaultKind ?? best.id);
  const [detail1, setDetail1] = useState('');
  const [detail2, setDetail2] = useState('');
  const [notes, setNotes] = useState('');
  const def = offerDef(kind);

  function build() {
    const id = crypto.randomUUID();
    addBuild(lead.id, {
      id,
      kind,
      at: new Date().toISOString(),
      form: { detail1, detail2, notes },
    });
    onClose();
    navigate(`/preview/${lead.id}/${id}`);
  }

  return (
    <Modal title="Build a deliverable" subtitle={`For ${lead.business}. The preview is branded and ready to print or send.`} onClose={onClose}>
      <div className="stack">
        <Field label="Offer">
          <select className="select" value={kind} onChange={(e) => setKind(e.target.value as OfferId)}>
            {offersConfig.offers.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label} — {priceLabelFor(o.id, best.currency)} {o.priceNote}
              </option>
            ))}
          </select>
        </Field>
        <p className="small muted">{def.deliverable}. {def.pitch}</p>
        <Field label={def.form.detail1Label}>
          <input className="input" value={detail1} onChange={(e) => setDetail1(e.target.value)} placeholder={def.form.detail1Placeholder} />
        </Field>
        <Field label={def.form.detail2Label}>
          <input className="input" value={detail2} onChange={(e) => setDetail2(e.target.value)} placeholder={def.form.detail2Placeholder} />
        </Field>
        <Field label="Notes from the call (optional)">
          <textarea className="textarea" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="What they said, what they want first" />
        </Field>
        <div className="row spread" style={{ marginTop: 4 }}>
          <span className="small muted">Saved on this lead with the date.</span>
          <button className="btn primary" onClick={build}>
            Build preview
          </button>
        </div>
      </div>
    </Modal>
  );
}
