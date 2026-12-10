import { useMemo, useRef } from 'react';
import { buildDeliverable, deliverableTitle } from '../lib/deliverable';
import { useAppState } from '../lib/useStore';
import { download, fmtDateTime } from '../lib/format';
import { navigate } from '../lib/router';
import { CopyButton, EmptyState } from '../components/ui';
import { emailConfig } from '../lib/scoring';

export function PreviewPage({ leadId, buildId }: { leadId: string; buildId: string }) {
  const state = useAppState();
  const lead = state.leads.find((l) => l.id === leadId);
  const build = lead?.builds?.find((b) => b.id === buildId);
  const frame = useRef<HTMLIFrameElement>(null);

  const html = useMemo(() => (lead && build ? buildDeliverable(lead, build) : ''), [lead, build]);

  if (!lead || !build) {
    return (
      <div className="page">
        <EmptyState title="Preview not found" action={<button className="btn" onClick={() => navigate('/leads')}>Back to leads</button>}>
          The lead or the build record is not in this browser. Build a new preview from the lead’s detail view.
        </EmptyState>
      </div>
    );
  }

  const link = `${window.location.origin}${window.location.pathname}#/preview/${lead.id}/${build.id}`;
  const message = `Hi — thanks for the call. Here is the ${build.kind === 'reviews' ? 'review reply sample' : build.kind === 'social' ? 'social plan' : build.kind === 'design' ? 'design sheet' : 'website preview'} I mentioned for ${lead.business}. It is a preview, no charge to look.\n\n${link}\n\n— ${emailConfig.sender.name}, ${emailConfig.sender.business}`;

  return (
    <div className="page">
      <div className="page-head" style={{ marginBottom: 10 }}>
        <div>
          <div className="eyebrow">Deliverable · {fmtDateTime(build.at)}</div>
          <h1>{deliverableTitle(lead, build)}</h1>
          <p className="sub">
            Made for {lead.business}. Print to PDF, or save the page as a file, then send it during the call.
          </p>
        </div>
        <div className="row">
          <button className="btn" onClick={() => frame.current?.contentWindow?.print()}>Print / PDF</button>
          <button className="btn" onClick={() => download(`${lead.business.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-${build.kind}.html`, html, 'text/html;charset=utf-8')}>
            Save HTML
          </button>
          <CopyButton text={link} label="Copy link" small={false} />
          <CopyButton text={message} label="Copy message" small={false} />
        </div>
      </div>

      <div className="notice" style={{ marginBottom: 10 }}>
        <span>
          <strong>Recorded on the lead.</strong> {lead.business} now shows this {build.kind} preview, built {fmtDateTime(build.at)}, in its notes
          and detail view. Save the PDF if you want to send it from another device.
        </span>
      </div>

      <iframe ref={frame} className="preview-frame" title={`${build.kind} preview for ${lead.business}`} srcDoc={html} />

      <div className="row spread" style={{ marginTop: 10 }}>
        <button className="btn ghost" onClick={() => navigate(`/leads/${lead.id}`)}>← Back to {lead.business}</button>
        <span className="small muted">Branded with your contact details · {build.form.detail1 || 'default details'}</span>
      </div>
    </div>
  );
}
