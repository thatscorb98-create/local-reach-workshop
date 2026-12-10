import { useMemo, useState } from 'react';
import type { DashData } from './useDashData';
import { dashConfig } from '../lib/dash/config';
import { previewOf } from '../lib/dash/model';
import { writeRow } from '../lib/dash/db';
import { classifyReply } from '../lib/replies';
import { draftAnswer } from '../lib/dash/replyDraft';
import { scored } from '../lib/dash/model';
import type { Lead } from '../lib/types';

function draftFor(data: DashData, row: DashData['replies'][number]): string {
  const lead: Lead | undefined =
    data.leads.find((l) => l.id === row.lead_id) ??
    data.leads.find((l) => l.email && row.sender && l.email.toLowerCase() === row.sender.toLowerCase());
  if (!lead) return row.draft ?? '';
  const { offer } = scored(lead);
  const flags = classifyReply(row.preview ?? '');
  return draftAnswer({
    business: lead.business,
    text: row.preview ?? '',
    offer: { label: offer.label, priceNote: offer.priceNote },
    priceLabel: offer.priceLabel,
    asksPrice: flags.asksPrice,
    asksCall: flags.asksCall,
  });
}

export function Replies({ data }: { data: DashData }) {
  const rows = useMemo(() => data.replies, [data.replies]);
  const [copied, setCopied] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(rows[0]?.id ?? null);

  if (!rows.length) {
    return (
      <div className="dash-shell">
        <h1 className="dash-h1">Replies.</h1>
        <p className="dash-sub">No reply has arrived. Run the inbox check on the desk, then tap Sync.</p>
        <a className="dash-btn" href="#/app/today">Back to today</a>
      </div>
    );
  }

  async function copy(id: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(id);
      setTimeout(() => setCopied(null), 1500);
    } catch {
      setCopied(null);
    }
  }

  async function mark(row: DashData['replies'][number], handled: boolean) {
    await writeRow('replies', { id: row.id, handled }, true);
    data.updateReply(row.id, { handled });
  }

  return (
    <div className="dash-shell">
      <h1 className="dash-h1">Replies.</h1>
      <p className="dash-sub">{rows.filter((r) => !r.handled).length} still need an answer.</p>

      {rows.map((row) => {
        const draft = draftFor(data, row);
        const isOpen = open === row.id;
        return (
          <div className="dash-card" key={row.id}>
            <div className="dash-chips" style={{ marginTop: 0 }}>
              <span className="dash-chip">{new Date(row.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</span>
              <span className={`dash-chip ${row.handled ? 'ok' : 'warn'}`}>{row.handled ? 'Handled' : 'Waiting'}</span>
            </div>
            <div style={{ fontWeight: 640, marginTop: 8 }}>{row.subject || 'Reply'}</div>
            <div className="dash-meta" style={{ wordBreak: 'break-word' }}>{row.sender}</div>
            <p style={{ margin: '8px 0 0' }}>{previewOf(row)}</p>

            <button className="dash-btn" style={{ marginTop: 12 }} onClick={() => setOpen(isOpen ? null : row.id)} aria-expanded={isOpen}>
              {isOpen ? 'Hide the answer' : 'Show the answer'}
            </button>

            {isOpen ? (
              <>
                <div className="dash-draft">{draft || 'No answer yet. The lead is not in the list, so write one by hand.'}</div>
                <div className="dash-row">
                  <button className="dash-btn" onClick={() => copy(row.id, draft)}>
                    {copied === row.id ? 'Copied' : 'Copy'}
                  </button>
                  <a
                    className="dash-btn"
                    href={`mailto:${encodeURIComponent(row.sender)}?subject=${encodeURIComponent(`Re: ${row.subject ?? dashConfig.business.name}`)}&body=${encodeURIComponent(draft)}`}
                    onClick={() => void mark(row, true)}
                  >
                    Send
                  </a>
                </div>
                <button className="dash-btn quiet" onClick={() => void mark(row, !row.handled)}>
                  {row.handled ? 'Mark waiting' : 'Mark handled'}
                </button>
              </>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
