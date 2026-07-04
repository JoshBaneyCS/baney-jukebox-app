import { useCallback, useEffect, useState } from 'react';
import { api, ApiError, type NowPlayingDTO, type RequestDTO } from '../lib/api';
import { useApp } from '../lib/app-context';
import { NowPlaying } from '../components/NowPlaying';
import { QueueItem } from '../components/QueueItem';
import { Footer } from '../components/Footer';
import { Notice, Spinner, useToast } from '../components/ui';

type AuthState = 'loading' | 'authed' | 'unauthed' | 'forbidden';

export function Admin() {
  const { config, refreshConfig } = useApp();
  const { node: toast, show } = useToast();
  const [auth, setAuth] = useState<AuthState>('loading');
  const [adminName, setAdminName] = useState('admin');
  const [now, setNow] = useState<NowPlayingDTO | null>(null);
  const [items, setItems] = useState<RequestDTO[]>([]);

  const errorParam = new URLSearchParams(window.location.search).get('error');

  const load = useCallback(async () => {
    try {
      const [list, playback] = await Promise.all([api.adminList(), api.getPlayback()]);
      setItems(list.items);
      setNow(playback.nowPlaying);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setAuth('unauthed');
      else if (e instanceof ApiError && e.status === 403) setAuth('forbidden');
    }
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const me = await api.adminMe();
        setAdminName(me.name);
        setAuth('authed');
        await load();
      } catch (e) {
        if (e instanceof ApiError && e.status === 403) setAuth('forbidden');
        else setAuth('unauthed');
      }
    })();
  }, [load]);

  useEffect(() => {
    if (auth !== 'authed') return;
    const t = window.setInterval(load, 4000);
    return () => window.clearInterval(t);
  }, [auth, load]);

  async function approve(id: string) {
    try {
      const res = await api.approve(id);
      if (res.queue.added) show('Added to the Spotify queue ✅');
      else if (res.queue.fallback) show('No active device — added to fallback playlist.');
      else show(res.queue.error ?? 'Approved, but could not queue.');
      await load();
    } catch (e) {
      show(e instanceof Error ? e.message : 'Approve failed.');
    }
  }
  async function reject(id: string) {
    try {
      await api.reject(id);
      await load();
    } catch (e) {
      show(e instanceof Error ? e.message : 'Reject failed.');
    }
  }
  async function skip() {
    const res = await api.skip();
    show(res.ok ? 'Skipped ⏭' : res.error ?? 'Skip failed.');
    await load();
  }
  async function toggleLock() {
    try {
      if (config?.requestsLocked) await api.unlock();
      else await api.lock();
      await refreshConfig();
      show(config?.requestsLocked ? 'Requests unlocked 🔓' : 'Requests locked 🔒');
    } catch (e) {
      show(e instanceof Error ? e.message : 'Failed.');
    }
  }
  async function clearQueue() {
    if (!window.confirm('Clear the whole request queue?')) return;
    const res = await api.clearQueue();
    show(`Cleared ${res.cleared} request(s) from the jukebox.`);
    await load();
  }

  if (auth === 'loading') {
    return (
      <div className="admin-shell">
        <div className="container center" style={{ paddingTop: 80 }}>
          <Spinner />
        </div>
      </div>
    );
  }

  if (auth === 'forbidden') {
    return (
      <div className="admin-shell">
        <div className="container" style={{ paddingTop: 40 }}>
          <Notice kind="error">
            Admin access is not available from this network. Connect from the admin network and try again.
          </Notice>
        </div>
      </div>
    );
  }

  if (auth === 'unauthed') {
    return (
      <div className="admin-shell">
        <div className="container" style={{ paddingTop: 40 }}>
          <div className="card">
            <h2>Admin sign-in</h2>
            <p className="muted">Sign in with your Baneynet account to manage the jukebox.</p>
            {errorParam === 'not_admin' && (
              <Notice kind="error">That account is not a jukebox admin.</Notice>
            )}
            {errorParam === 'auth_failed' && <Notice kind="error">Sign-in failed. Try again.</Notice>}
            <a className="btn btn-gold btn-block btn-lg" href="/auth/login" style={{ marginTop: 10 }}>
              Sign in with Keycloak
            </a>
          </div>
        </div>
      </div>
    );
  }

  const pending = items.filter((r) => r.status === 'pending');
  const upcoming = items.filter((r) => r.status === 'approved' || r.status === 'queued');

  return (
    <div className="admin-shell">
      <div className="container stack">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <div>
            <div className="section-title" style={{ color: 'var(--gold)' }}>Admin · {adminName}</div>
            <h2 style={{ margin: 0 }}>{config?.eventName}</h2>
          </div>
          <a className="btn btn-outline" href="/auth/logout">Sign out</a>
        </div>

        <NowPlaying now={now} />

        <div className="card">
          <div className="section-title">Pending requests ({pending.length})</div>
          {pending.length === 0 ? (
            <p className="muted">No requests waiting for approval.</p>
          ) : (
            <div className="stack">
              {pending.map((r) => (
                <div key={r.id} className="stack" style={{ gap: 8 }}>
                  <QueueItem request={r} showVotes />
                  <div className="row">
                    <button className="btn btn-blue grow" onClick={() => approve(r.id)}>Approve ▶</button>
                    <button className="btn btn-outline" onClick={() => reject(r.id)}>Reject</button>
                  </div>
                  <hr className="hr" />
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card">
          <div className="section-title">Approved / up next ({upcoming.length})</div>
          {upcoming.length === 0 ? (
            <p className="muted">Nothing queued yet.</p>
          ) : (
            <div className="stack">
              {upcoming.map((r) => (
                <QueueItem key={r.id} request={r} showVotes />
              ))}
            </div>
          )}
        </div>
        <Footer light note={false} />
      </div>

      <div className="admin-bar">
        <button className="btn btn-ghost grow" onClick={skip}>⏭ Skip</button>
        <button className="btn btn-ghost grow" onClick={toggleLock}>
          {config?.requestsLocked ? '🔓 Unlock' : '🔒 Lock'}
        </button>
        <button className="btn btn-ghost grow" onClick={clearQueue}>🗑 Clear queue</button>
      </div>
      {toast}
    </div>
  );
}
