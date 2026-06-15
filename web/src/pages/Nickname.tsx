import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { useApp } from '../lib/app-context';
import { Notice } from '../components/ui';

export function Nickname() {
  const { session, refreshSession } = useApp();
  const navigate = useNavigate();
  const [name, setName] = useState(session?.nickname ?? '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setErr('Please enter a display name.');
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      await api.setNickname(name.trim());
      await refreshSession();
      navigate('/search');
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Something went wrong.');
      setBusy(false);
    }
  }

  return (
    <form className="stack" onSubmit={save}>
      <div className="card">
        <div className="section-title">Almost there</div>
        <h2>What name should we show with your request?</h2>
        <p className="muted">Shown next to songs you request — first name or a nickname is perfect.</p>
        <input
          className="input"
          value={name}
          maxLength={30}
          placeholder="e.g. Josh or DJ Baney"
          onChange={(e) => setName(e.target.value)}
          autoFocus
        />
        {err && <Notice kind="error">{err}</Notice>}
        <button className="btn btn-primary btn-block btn-lg" disabled={busy} style={{ marginTop: 12 }}>
          {busy ? 'Saving…' : 'Continue'}
        </button>
      </div>
    </form>
  );
}
