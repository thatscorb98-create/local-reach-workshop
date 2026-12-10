import { useEffect, useState, type ReactNode } from 'react';
import type { Band, OfferDecision } from '../lib/types';
import { copyText } from '../lib/format';

export function ScoreValue({ score, band }: { score: number; band: Band }) {
  return (
    <div style={{ display: 'grid', justifyItems: 'end', gap: 2 }}>
      <span className={`score ${score >= 80 ? 'hot' : score < 50 ? 'score-low' : ''}`}>
        {score}
        <small>/100</small>
      </span>
      <span className="band" style={{ color: score >= 80 ? 'var(--accent-ink)' : 'var(--ink-3)' }}>
        {band.label}
      </span>
    </div>
  );
}

export function OfferChip({ offer }: { offer: OfferDecision }) {
  return (
    <span className="chip accent">
      {offer.label} <strong style={{ fontWeight: 650 }}>{offer.priceLabel}</strong>
      {offer.id === 'social' ? '/mo' : ''}
    </span>
  );
}

export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-mark">·</div>
      <h3>{title}</h3>
      {children ? <p>{children}</p> : null}
      {action}
    </div>
  );
}

export function Stat({ value, label, foot }: { value: ReactNode; label: string; foot?: ReactNode }) {
  return (
    <div className="stat">
      <div className="stat-num">{value}</div>
      <div className="stat-label">{label}</div>
      {foot ? <div className="stat-foot">{foot}</div> : null}
    </div>
  );
}

export function Notice({ tone = 'plain', children }: { tone?: 'plain' | 'warn' | 'ok' | 'bad'; children: ReactNode }) {
  return <div className={`notice ${tone === 'plain' ? '' : tone}`}>{children}</div>;
}

export function CopyButton({ text, label = 'Copy', small = true, className = '' }: { text: string; label?: string; small?: boolean; className?: string }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(false), 1600);
    return () => clearTimeout(t);
  }, [done]);
  return (
    <button
      type="button"
      className={`btn ${small ? 'sm' : ''} ${className}`}
      onClick={async () => {
        const ok = await copyText(text);
        if (ok) setDone(true);
      }}
    >
      {done ? 'Copied' : label}
    </button>
  );
}

export function Modal({ title, subtitle, onClose, children }: { title: string; subtitle?: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="modal-wrap" role="dialog" aria-modal="true" aria-label={title} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal">
        <div className="row spread" style={{ alignItems: 'flex-start', marginBottom: 14 }}>
          <div>
            <h2>{title}</h2>
            {subtitle ? <p className="sub">{subtitle}</p> : null}
          </div>
          <button className="btn ghost" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}
