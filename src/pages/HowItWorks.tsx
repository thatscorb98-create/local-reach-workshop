import { emailConfig, offersConfig, scoringConfig } from '../lib/scoring';
import { navigate } from '../lib/router';
import { Notice } from '../components/ui';
import type { SignalId } from '../lib/types';

const weightKeys = Object.keys(scoringConfig.weights) as SignalId[];

export function HowItWorksPage() {
  const totalWeight = weightKeys.reduce((sum, key) => sum + scoringConfig.weights[key], 0);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="eyebrow">How it works</div>
          <h1>The rules, in plain words.</h1>
          <p className="sub">
            This page reads the same config files as the app. The weights, offers, prices and email rules below cannot drift from what the
            app does.
          </p>
        </div>
        <div className="row">
          <button className="btn" onClick={() => navigate('/scoring')}>Edit weights</button>
          <button className="btn" onClick={() => navigate('/emails')}>See emails</button>
        </div>
      </div>

      <div className="stack">
        <section className="card">
          <div className="eyebrow">1 · The score</div>
          <h3>Seven signals, one number.</h3>
          <p className="small" style={{ marginTop: 6 }}>
            Each signal gets a value from 0 to 1 from the lead’s own data. Multiply the value by its weight. Add the points. Divide by the
            total weight and multiply by 100. The result is the score, rounded to a whole number.
          </p>
          <pre className="script" style={{ marginTop: 9 }}>
{`score = round( sum(value × weight) / sum(weight) × 100 )`}
          </pre>
          <div className="table-wrap" style={{ marginTop: 10 }}>
            <table className="table">
              <thead>
                <tr>
                  <th>Signal</th>
                  <th className="num">Weight</th>
                  <th className="num">Share</th>
                  <th>What moves the value</th>
                </tr>
              </thead>
              <tbody>
                {weightKeys.map((key) => (
                  <tr key={key}>
                    <td><strong>{scoringConfig.signals[key].label}</strong></td>
                    <td className="num">{scoringConfig.weights[key]}</td>
                    <td className="num">{Math.round((scoringConfig.weights[key] / totalWeight) * 100)}%</td>
                    <td className="small">{scoringConfig.signals[key].definition}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="small muted" style={{ marginTop: 8 }}>
            Weights live in <span className="mono">config/scoring.json</span>. They are also editable on the Scoring page and saved in this
            browser. If the weights add to anything other than 100, the app still scales the result to 100.
          </p>
        </section>

        <section className="card">
          <div className="eyebrow">2 · Value scales</div>
          <div className="stack-sm">
            {weightKeys.map((key) => (
              <div key={key}>
                <div className="signal-name" style={{ marginBottom: 4 }}>{scoringConfig.signals[key].label}</div>
                <div className="row tight">
                  {scoringConfig.signals[key].scale.map((s) => (
                    <span className="chip" key={`${key}-${s.when}`}>
                      {s.when} → <strong>{typeof s.value === 'number' ? s.value.toFixed(2).replace(/0$/, '') : s.value}</strong>
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="card">
          <div className="eyebrow">3 · The best offer</div>
          <h3>A rule, not a guess.</h3>
          <p className="small" style={{ marginTop: 5 }}>{scoringConfig.offerRulesNote}</p>
          <div className="table-wrap" style={{ marginTop: 10 }}>
            <table className="table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Offer</th>
                  <th>Price</th>
                  <th>First rule that matches</th>
                </tr>
              </thead>
              <tbody>
                {offersConfig.rules.map((rule, i) => {
                  const offer = offersConfig.offers.find((o) => o.id === rule.offer)!;
                  return (
                    <tr key={rule.offer}>
                      <td className="num">{i + 1}</td>
                      <td><strong>{offer.label}</strong></td>
                      <td>{offer.priceLabel} <span className="muted">{offer.priceNote}</span></td>
                      <td className="small">{rule.when}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="small muted" style={{ marginTop: 8 }}>
            Fallback: {offersConfig.fallback.reason} Prices and rules live in <span className="mono">config/offers.json</span>.
          </p>
        </section>

        <section className="card">
          <div className="eyebrow">4 · The email check</div>
          <h3>Every email must pass all of this.</h3>
          <ul className="small" style={{ marginTop: 8, paddingLeft: 18 }}>
            <li>The business name is in the first two lines.</li>
            <li>One specific observation comes from this lead’s data: reviews, rating, site status or last social post.</li>
            <li>The offer is the one the rule picks, and the price matches that offer.</li>
            <li>The sender name, business and email are exact.</li>
            <li>The opt-out line is exact: “{emailConfig.optOut}”</li>
            <li>The subject is not all caps, has at most {emailConfig.checks.maxExclamation} exclamation mark, and is under {emailConfig.checks.subjectMaxLength} characters.</li>
            <li>No banned hype words: {emailConfig.checks.bannedWords.join(', ')}.</li>
            <li>Under {emailConfig.checks.maxWords} words.</li>
            <li>Exactly one clear ask (one question mark).</li>
          </ul>
          <p className="small muted" style={{ marginTop: 8 }}>
            If a draft fails any line, it is held. A held draft can be regenerated, but it cannot be sent. Rules and the banned word list
            live in <span className="mono">config/email.json</span>.
          </p>
        </section>

        <section className="card">
          <div className="eyebrow">5 · The daily batch</div>
          <h3>{emailConfig.daily.emailCap} emails, {emailConfig.daily.callBatch} calls, one per lead.</h3>
          <ul className="small" style={{ marginTop: 8, paddingLeft: 18 }}>
            <li>The email batch is the top {emailConfig.daily.emailCap} leads with an email, by today’s weights.</li>
            <li>One email per lead. A lead emailed on any earlier day never appears again.</li>
            <li>Contacted and opted-out leads never enter a batch. Leads with no email are skipped.</li>
            <li>Sent counts are kept by date. The hard cap is {emailConfig.daily.emailCap} a day.</li>
            <li>Sending goes one email at a time, with {emailConfig.daily.sendDelaySeconds} seconds between sends. You can stop after the current one.</li>
            <li>The call batch is the top {emailConfig.daily.callBatch} leads with a phone that no email has touched.</li>
          </ul>
        </section>

        <section className="card">
          <div className="eyebrow">6 · Data rules</div>
          <ul className="small" style={{ marginTop: 8, paddingLeft: 18 }}>
            <li>The seed list holds 60 fictional Cleveland-area businesses. Phones use 555-01xx, emails use example.com, and the UI marks them “Sample data”.</li>
            <li>Your imports, notes, weights, sends and built previews stay in this browser’s storage. Nothing is uploaded.</li>
            <li>A CSV import merges by business name. Your notes, builds and pipeline status stay on the lead.</li>
            <li>The optional live source writes <span className="mono">public/data/leads.live.json</span> from Google Places. It stays off until a key exists in <span className="mono">.env</span>. No key is needed for the app to run.</li>
            <li>Emails are only sent to a lead’s email on file. The app sends nothing except the batch you start.</li>
          </ul>
        </section>

        <section className="card">
          <div className="eyebrow">7 · Deliverable previews</div>
          <p className="small">
            A preview is built from an offer, one or two details you type, and the lead’s own name, category and neighbourhood. It is
            branded “Made for …” with your contact details, prints to PDF, and is recorded on the lead with the date. Four kinds: one-page
            website, three sample review replies, a social plan, and a design sheet.
          </p>
        </section>

        <Notice tone="warn">
          <span>
            Sample data is for testing the app, not for real outreach. Import real businesses before you send, and keep the opt-out line in
            every email.
          </span>
        </Notice>
      </div>
    </div>
  );
}
