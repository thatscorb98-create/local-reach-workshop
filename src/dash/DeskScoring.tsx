// The scoring screen reads every number from config. No weight, band or floor
// is written here: change config/scoring.json or config/rules.json and this
// page follows.
import { offersConfig, scoringConfig } from '../lib/scoring';
import { rulesConfig } from '../lib/rules';
import { Desk } from './Desk';

const keys = Object.keys(scoringConfig.weights) as (keyof typeof scoringConfig.weights)[];
const total = keys.reduce((sum, key) => sum + (Number(scoringConfig.weights[key]) || 0), 0);

export function DeskScoring() {
  const sheet = rulesConfig.callSheet;
  const needGate = rulesConfig.economics.needGate;

  return (
    <Desk
      active="scoring"
      title="Scoring"
      lede="Weights, bands and the call floors, read from config/scoring.json and config/rules.json. Nothing on this page is typed in by hand."
    >
      <section className="desk-panel">
        <div className="t-panel-head">
          <div>
            <div className="t-panel-label">Weights</div>
            <div className="t-panel-title">What the score counts</div>
          </div>
          <div className="t-panel-note">Total {total}</div>
        </div>
        <div>
          {keys.map((key) => {
            const weight = Number(scoringConfig.weights[key]) || 0;
            const share = total > 0 ? (weight / total) * 100 : 0;
            return (
              <div className="desk-weight" key={key}>
                <div>
                  <div className="desk-weight-name">{scoringConfig.signals[key].label}</div>
                  <div className="desk-line">{share.toFixed(1)}% of the score</div>
                  <div className="desk-bar" aria-hidden="true">
                    <span style={{ width: `${share.toFixed(1)}%` }} />
                  </div>
                </div>
                <div className="desk-weight-num">{weight}</div>
              </div>
            );
          })}
        </div>
      </section>

      <section className="desk-panel" style={{ marginTop: 12 }}>
        <div className="t-panel-head">
          <div>
            <div className="t-panel-label">Bands</div>
            <div className="t-panel-title">Score to name</div>
          </div>
          <div className="t-panel-note">{scoringConfig.bands.length} bands</div>
        </div>
        <div>
          {scoringConfig.bands.map((band) => (
            <div className="desk-band" key={band.id}>
              <span>{band.label}</span>
              <span className="desk-band-range">
                {band.min} to {band.max}
              </span>
            </div>
          ))}
        </div>
      </section>

      <section className="desk-panel" style={{ marginTop: 12 }}>
        <div className="t-panel-head">
          <div>
            <div className="t-panel-label">Rules</div>
            <div className="t-panel-title">The floors in force</div>
          </div>
          <div className="t-panel-note">config/rules.json</div>
        </div>
        <div>
          <div className="desk-band">
            <span>Hot lead, and the call sheet bar</span>
            <span className="desk-band-range">{sheet.hotMin}</span>
          </div>
          <div className="desk-band">
            <span>Warm band floor</span>
            <span className="desk-band-range">{sheet.warmMin}</span>
          </div>
          <div className="desk-band">
            <span>Call sheet size</span>
            <span className="desk-band-range">{sheet.size}</span>
          </div>
          <div className="desk-band">
            <span>Swap margin</span>
            <span className="desk-band-range">{sheet.swapMargin}</span>
          </div>
          <div className="desk-band">
            <span>Need gate</span>
            <span className="desk-band-range">{needGate}</span>
          </div>
        </div>
      </section>

      <section className="desk-panel" style={{ marginTop: 12 }}>
        <div className="t-panel-head">
          <div>
            <div className="t-panel-label">Offers</div>
            <div className="t-panel-title">The first rule that fits wins</div>
          </div>
          <div className="t-panel-note">{offersConfig.rules.length} rules</div>
        </div>
        <div>
          {offersConfig.rules.map((rule) => (
            <div className="desk-band" key={rule.offer}>
              <span>{rule.reason}</span>
              <span className="desk-band-range">{rule.offer}</span>
            </div>
          ))}
        </div>
      </section>
    </Desk>
  );
}
