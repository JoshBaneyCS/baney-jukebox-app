import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { useApp } from '../lib/app-context';
import { nextRequestStep } from '../lib/flow';
import { Notice } from '../components/ui';

export function Tos() {
  const { config, session, refreshSession } = useApp();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function agree() {
    setBusy(true);
    setErr(null);
    try {
      await api.acceptTos();
      await refreshSession();
      navigate(nextRequestStep(config, { ...(session ?? { nickname: null, tosAccepted: true }), tosAccepted: true }));
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Something went wrong.');
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <div className="card">
        <div className="section-title">Music request rules</div>
        <h2>Keep it family-friendly</h2>
        <ul style={{ lineHeight: 1.7, color: 'var(--ink)' }}>
          <li>Keep it family-friendly — this is a family reunion. 🎆</li>
          <li>No spam, and don’t flood the queue.</li>
          <li>The host gets final say and may approve, skip, or reject songs.</li>
          <li>Your display name may appear on the party screen.</li>
        </ul>
        {err && <Notice kind="error">{err}</Notice>}
        <button className="btn btn-primary btn-block btn-lg" disabled={busy} onClick={agree}>
          {busy ? 'One sec…' : 'I Agree — Let’s Go'}
        </button>
      </div>
    </div>
  );
}
