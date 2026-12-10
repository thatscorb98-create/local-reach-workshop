// The frame every wide desk page shares: a title, a rail of desk sections
// (a row of pills on a phone, a sticky column from 900 px up) and the panel
// column. The panels wear the same glass skin as Today.
import type { ReactNode } from 'react';
import { deskNav } from './nav';

export function Desk({
  active,
  title,
  lede,
  children,
}: {
  active: string;
  title: string;
  lede: string;
  children: ReactNode;
}) {
  return (
    <div className="desk">
      <div className="desk-head">
        <div className="t-eyebrow">The desk</div>
        <h1 className="t-title">{title}</h1>
        <p className="desk-lede">{lede}</p>
      </div>
      <div className="desk-grid">
        <nav className="desk-side" aria-label="Desk sections">
          {deskNav.map((item) => (
            <a key={item.path} href={`#${item.path}`} aria-current={item.view === active ? 'page' : undefined}>
              {item.label}
            </a>
          ))}
        </nav>
        <div className="desk-main">{children}</div>
      </div>
    </div>
  );
}
