import { useMemo } from 'react';
import type { SignalId, Weights } from '../lib/types';
import { scoreLead, scoringConfig } from '../lib/scoring';
import { setWeights, todayISO } from '../lib/store';
import { useAppState } from '../lib/useStore';
import { download } from '../lib/format';
import { navigate } from '../lib/router';
import { OfferChip } from '../components/ui';

const weightKeys = Object.keys(scoringConfig.weights) as SignalId[];
const balanced = scoringConfig.presets.find((p) => p.id === 'balanced')?.weights ?? scoringConfig.weights;

export function ScoringPage() {
  const state = useAppState();
  const weights = state.weights;
  const total = weightKeys.reduce((sum, k) => sum + (Number(weights[k]) || 0), 0);

  const baselineRanks = useMemo(() => {
    const sorted = [...state.leads].sort((a, b) => scoreLead(b, balanced).score - scoreLead(a, balanced).score);
    return new Map(sorted.map((l, i) => [l.id, i + 1]));
  }, [state.leads]);

  const ranked = useMemo(
    () =>
      state.leads
        .map((lead) => {
          const score = scoreLead(lead, weights);
          return { lead, result: score, baseScore: scoreLead(lead, balanced).score, baseRank: baselineRanks.get(lead.id) ?? 0 };
        })
        .sort((a, b) => b.result.score - a.result.score),
    [state.leads, weights, baselineRanks],
  );

  const rankMap = new Map(ranked.map((r, i) => [r.lead.id, i + 1]));
  const top = ranked.slice(0, 12);

  function apply(id: string) {
    const preset = scoringConfig.presets.find((p) => p.id === id);
    if (preset) setWeights({ ...preset.weights }, preset.id);
  }

  function change(key: SignalId, value: number) {
    const next: Weights = { ...weights, [key]: Math.max(0, Math.min(60, Math.round(value))) };
    setWeights(next, 'custom');
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="eyebrow">Scoring</div>
          <h1>Every weight in one place.</h1>
          <p className="sub">
            Weights are saved in this browser and used everywhere: Today, Leads, Emails and Calls. Points are scaled to the total weight,
            so the score always lands on 0–100.
          </p>
        </div>
        <div className="row">
          <button
            className="btn"
            onClick={() =>
              download(
                `scoring-weights-${todayISO()}.json`,
                JSON.stringify(
                  {
                    exportedAt: new Date().toISOString(),
                    preset: state.presetId,
                    weights,
                    base: scoringConfig.base,
                    maxMiles: scoringConfig.maxMiles,
                  },
                  null,
                  2,
                ),
                'application/json',
              )
            }
          >
            Export JSON
          </button>
          <button className="btn" onClick={() => apply('balanced')}>
            Reset
          </button>
        </div>
      </div>

      <div className="stack">
        <div className="card">
          <div className="row spread" style={{ alignItems: 'flex-start' }}>
            <div>
              <div className="eyebrow">Presets</div>
              <h3>{scoringConfig.presets.find((p) => p.id === state.presetId)?.label ?? 'Custom mix'}</h3>
              <p className="small muted" style={{ marginTop: 3 }}>
                {scoringConfig.presets.find((p) => p.id === state.presetId)?.description ?? 'Your own numbers. They stay until you pick a preset or reset.'}
              </p>
            </div>
            <span className="chip">Total weight {total}</span>
          </div>
          <div className="row" style={{ marginTop: 10 }}>
            {scoringConfig.presets.map((p) => (
              <button key={p.id} className={`btn ${state.presetId === p.id ? 'dark' : ''}`} onClick={() => apply(p.id)}>
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <div className="card">
          <div className="eyebrow" style={{ marginBottom: 6 }}>Weights</div>
          {weightKeys.map((key) => {
            const meta = scoringConfig.signals[key];
            const share = total > 0 ? (weights[key] / total) * 100 : 0;
            return (
              <div className="weight-row" key={key}>
                <div>
                  <div className="signal-name">{meta.label}</div>
                  <div className="small muted">{meta.short} · {share.toFixed(1)}% of the score</div>
                </div>
                <input
                  className="input weight-number"
                  type="number"
                  min={0}
                  max={60}
                  value={weights[key]}
                  onChange={(e) => change(key, Number(e.target.value))}
                  aria-label={`${meta.label} weight number`}
                />
                <input
                  className="weight-range"
                  type="range"
                  min={0}
                  max={40}
                  step={1}
                  value={weights[key]}
                  onChange={(e) => change(key, Number(e.target.value))}
                  aria-label={`${meta.label} weight`}
                />
              </div>
            );
          })}
          <p className="small muted" style={{ marginTop: 10 }}>
            The numbers do not need to add up to 100. The app divides by the total, so a weight of 22 of 100 is the same share as 44 of 200.
          </p>
        </div>

        <div className="card">
          <div className="row spread">
            <div>
              <div className="eyebrow">Live preview</div>
              <h3>How the ranking changes</h3>
              <p className="small muted" style={{ marginTop: 3 }}>
                Compared with the balanced preset. Move a weight and this list moves with it.
              </p>
            </div>
            <button className="btn sm" onClick={() => navigate('/leads')}>Open leads</button>
          </div>
          <div className="table-wrap" style={{ marginTop: 10 }}>
            <table className="table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Business</th>
                  <th className="num">Score</th>
                  <th className="num">Balanced</th>
                  <th className="num">Move</th>
                  <th>Best offer</th>
                </tr>
              </thead>
              <tbody>
                {top.map((row, i) => {
                  const move = row.baseRank - (i + 1);
                  return (
                    <tr key={row.lead.id}>
                      <td className="num">{i + 1}</td>
                      <td>
                        <button className="collapse-toggle" onClick={() => navigate(`/leads/${row.lead.id}`)}>
                          {row.lead.business}
                        </button>
                        <span className="small muted" style={{ display: 'block' }}>
                          {row.lead.category} · {row.lead.neighborhood}
                        </span>
                      </td>
                      <td className="num"><strong>{row.result.score}</strong></td>
                      <td className="num muted">{row.baseScore}</td>
                      <td className="num" style={{ color: move > 0 ? 'var(--ok)' : move < 0 ? 'var(--bad)' : 'var(--ink-3)' }}>
                        {move > 0 ? `▲ ${move}` : move < 0 ? `▼ ${Math.abs(move)}` : '—'}
                      </td>
                      <td><OfferChip offer={row.result.bestOffer} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="small muted" style={{ marginTop: 8 }}>
            Full list: {state.leads.length} leads. Rank changes use the whole list, not only these 12.
          </p>
        </div>

        <div className="card">
          <div className="eyebrow">What each signal measures</div>
          <div className="stack-sm" style={{ marginTop: 8 }}>
            {weightKeys.map((key) => (
              <div key={key} className="signal">
                <div className="signal-name">{scoringConfig.signals[key].label}</div>
                <div className="signal-points">{weights[key]}</div>
                <div className="signal-why">{scoringConfig.signals[key].definition}</div>
              </div>
            ))}
          </div>
          <p className="small muted" style={{ marginTop: 10 }}>
            The same definitions appear on How it works, read from <span className="mono">config/scoring.json</span>. Change the file or the
            numbers above; both pages stay in step.
          </p>
          <p className="small muted" style={{ marginTop: 4 }}>
            {rankMap.size} leads scored with these weights.
          </p>
        </div>
      </div>
    </div>
  );
}
