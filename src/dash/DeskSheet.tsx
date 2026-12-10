// Today's call sheet, in the order the desk made it: name, phone, area, the
// one reason to call, and the first line to say.
import { dashConfig } from '../lib/dash/config';
import { callQueue } from '../lib/dash/model';
import { Desk } from './Desk';
import type { DashData } from './useDashData';

export function DeskSheet({ data }: { data: DashData }) {
  const queue = callQueue(data.leads, data.calls, data.deals);

  return (
    <Desk
      active="sheet"
      title="Call sheet"
      lede={`${queue.length} of ${dashConfig.calls.perDay} calls ready. Calls done today drop off this list by themselves.`}
    >
      <section className="desk-panel">
        <div className="t-panel-head">
          <div>
            <div className="t-panel-label">Today</div>
            <div className="t-panel-title">Work down the list</div>
          </div>
          <div className="t-panel-note">{queue.length} ready</div>
        </div>

        {queue.length ? (
          <div className="desk-list">
            {queue.map((lead, index) => (
              <div className="desk-row desk-row-sheet" key={lead.id}>
                <div>
                  <div className="desk-name">
                    {index + 1}. {lead.business}
                  </div>
                  <div className="desk-line">
                    {lead.phone ? (
                      <a className="desk-phone" href={`tel:${lead.phone.replace(/[^\d+]/g, '')}`}>
                        {lead.phone}
                      </a>
                    ) : (
                      'No phone'
                    )}
                    {lead.neighborhood ? ` · ${lead.neighborhood}` : ''}
                  </div>
                  <div className="desk-line">{lead.reason}</div>
                  {lead.firstLine ? <div className="desk-line desk-say">“{lead.firstLine}”</div> : null}
                </div>
                <div className="desk-num">{lead.score}</div>
              </div>
            ))}
          </div>
        ) : (
          <p className="desk-empty">The sheet is empty. Run the finder, then tap Sync.</p>
        )}
      </section>
    </Desk>
  );
}
