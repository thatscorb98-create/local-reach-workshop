// Small drawing parts for the phone dashboard, drawn inline so the page carries
// no chart library. Every number comes from the rows the page already loaded.
import { useEffect, useRef, useState } from 'react';

export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduced(query.matches);
    const onChange = (event: MediaQueryListEvent) => setReduced(event.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);
  return reduced;
}

// Count a number up once, on the first paint. A reduced-motion phone gets the
// final number straight away.
export function useCountUp(target: number, duration = 700): number {
  const reduced = useReducedMotion();
  const [value, setValue] = useState(0);
  const started = useRef(false);
  useEffect(() => {
    if (reduced) {
      setValue(target);
      return;
    }
    if (started.current && value === target) return;
    started.current = true;
    let raf = 0;
    const start = performance.now();
    const step = (now: number) => {
      const part = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - part, 3);
      setValue(target * eased);
      if (part < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
    // The target is the only input that should restart the count.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, duration, reduced]);
  return value;
}

export interface Point {
  label: string;
  sub: string;
  value: number;
}

function line(points: { x: number; y: number }[]): string {
  if (!points.length) return '';
  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    const mid = (a.x + b.x) / 2;
    d += ` C ${mid.toFixed(1)} ${a.y.toFixed(1)}, ${mid.toFixed(1)} ${b.y.toFixed(1)}, ${b.x.toFixed(1)} ${b.y.toFixed(1)}`;
  }
  return d;
}

// A smooth area chart with a soft fill, a thin baseline and one dot on the last
// point. Tapping a day shows its value above the chart.
export function AreaChart({ points, height = 132 }: { points: Point[]; height?: number }) {
  const [picked, setPicked] = useState<number | null>(null);
  const width = 320;
  const top = 14;
  const bottom = height - 22;
  const max = Math.max(1, ...points.map((p) => p.value));
  const stepX = points.length > 1 ? (width - 24) / (points.length - 1) : 0;
  const coords = points.map((p, i) => ({
    x: 12 + i * stepX,
    y: bottom - (p.value / max) * (bottom - top),
  }));
  const path = line(coords);
  const area = `${path} L ${coords[coords.length - 1]?.x ?? 0} ${bottom} L ${coords[0]?.x ?? 0} ${bottom} Z`;
  const last = coords[coords.length - 1];
  const shown = picked !== null ? points[picked] : points[points.length - 1];

  return (
    <div className="t-chart">
      <div className="t-chart-read">
        <span className="t-chart-value">{shown?.value ?? 0}</span>
        <span className="t-chart-day">{shown?.label ?? ''}</span>
      </div>
      <svg viewBox={`0 0 ${width} ${height}`} width="100%" height={height} role="img" aria-label={`Emails sent per day, last ${points.length} days`}>
        <defs>
          <linearGradient id="area-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#7d8cff" stopOpacity="0.42" />
            <stop offset="100%" stopColor="#7d8cff" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        <line x1="12" y1={bottom} x2={width - 12} y2={bottom} stroke="rgba(255,255,255,0.14)" strokeWidth="1" />
        <path d={area} fill="url(#area-fill)" className="t-area" />
        <path d={path} fill="none" stroke="#9aa8ff" strokeWidth="2" strokeLinecap="round" className="t-line" />
        {last ? <circle cx={last.x} cy={last.y} r="3.4" fill="#d6dcff" stroke="#6f7dff" strokeWidth="1.5" /> : null}
        {points.map((point, i) => (
          <rect
            key={point.label}
            x={12 + i * stepX - stepX / 2}
            y={0}
            width={Math.max(stepX, 12)}
            height={height}
            fill="transparent"
            onClick={() => setPicked(i)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') setPicked(i);
            }}
            tabIndex={0}
            role="button"
            aria-label={`${point.label}: ${point.value}`}
          />
        ))}
      </svg>
      <div className="t-chart-axis">
        <span>{points[0]?.sub ?? ''}</span>
        <span>{points[points.length - 1]?.sub ?? ''}</span>
      </div>
    </div>
  );
}

// Horizontal bars whose widths are the real counts.
export function FunnelRow({ label, count, max, delay }: { label: string; count: number; max: number; delay: number }) {
  const share = max > 0 ? Math.max(count / max, count > 0 ? 0.02 : 0) : 0;
  return (
    <div className="t-funnel-row">
      <div className="t-funnel-top">
        <span className="t-funnel-label">{label}</span>
        <span className="t-funnel-count">{count}</span>
      </div>
      <div className="t-bar-track">
        <div className="t-bar-fill" style={{ width: `${share * 100}%`, animationDelay: `${delay}ms` }} />
      </div>
    </div>
  );
}

export function WeekBars({ label, won, quoted, max, delay }: { label: string; won: number; quoted: number; max: number; delay: number }) {
  const wonShare = max > 0 ? (won / max) * 100 : 0;
  const quotedShare = max > 0 ? (quoted / max) * 100 : 0;
  return (
    <div className="t-week">
      <div className="t-week-bars">
        <div className="t-week-bar won" style={{ height: `${Math.max(wonShare, won > 0 ? 3 : 0)}%`, animationDelay: `${delay}ms` }} />
        <div className="t-week-bar quoted" style={{ height: `${Math.max(quotedShare, quoted > 0 ? 3 : 0)}%`, animationDelay: `${delay + 60}ms` }} />
      </div>
      <div className="t-week-label">{label}</div>
    </div>
  );
}
