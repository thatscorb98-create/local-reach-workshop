import { useState } from 'react';
import { dashConfig } from '../lib/dash/config';
import { sendMagicLink } from '../lib/dash/auth';

export function SignIn({ error, onSignedIn }: { error: string | null; onSignedIn: () => void }) {
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(error);

  async function submit() {
    setBusy(true);
    setProblem(null);
    try {
      await sendMagicLink(dashConfig.signIn.email);
      setSent(true);
    } catch (err) {
      setProblem(err instanceof Error ? err.message : 'The link did not send.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="dash">
      <div className="dash-shell" style={{ paddingTop: 48 }}>
        <div className="dash-brand" style={{ fontSize: 14, letterSpacing: '0.08em', textTransform: 'uppercase' }}>
          {dashConfig.business.name}
        </div>
        <h1 className="dash-h1">{dashConfig.signIn.title}</h1>
        <p className="dash-sub">{dashConfig.signIn.blurb}</p>

        <div className="dash-field">
          <label htmlFor="email">Email</label>
          <input id="email" className="dash-input" type="email" value={dashConfig.signIn.email} readOnly autoComplete="email" />
        </div>

        <button className="dash-btn primary" onClick={submit} disabled={busy || sent}>
          {busy ? 'Sending…' : sent ? 'Link sent' : dashConfig.signIn.button}
        </button>

        {sent ? <div className="dash-banner">{dashConfig.signIn.sent}</div> : null}
        {problem ? <div className="dash-banner bad">{problem}</div> : null}

        <p className="dash-note" style={{ marginTop: 22 }}>
          Nothing here is sent to a lead. You send every email and make every call yourself.
        </p>
        <button className="dash-btn quiet" onClick={onSignedIn}>
          I already signed in
        </button>
      </div>
    </div>
  );
}
