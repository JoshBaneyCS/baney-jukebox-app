import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, ApiError, type TrackDTO } from '../lib/api';
import { useApp } from '../lib/app-context';
import { nextRequestStep } from '../lib/flow';
import { TrackRow } from '../components/TrackRow';
import { Notice, Spinner, useToast } from '../components/ui';

export function Search() {
  const { config, session } = useApp();
  const navigate = useNavigate();
  const { node: toast, show } = useToast();
  const [q, setQ] = useState('');
  const [tracks, setTracks] = useState<TrackDTO[]>([]);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [searched, setSearched] = useState(false);
  const debounce = useRef<number | undefined>(undefined);

  // Guard: enforce TOS + nickname before allowing requests.
  useEffect(() => {
    const step = nextRequestStep(config, session);
    if (step !== '/search') navigate(step, { replace: true });
  }, [config, session, navigate]);

  function onChange(value: string) {
    setQ(value);
    window.clearTimeout(debounce.current);
    if (value.trim().length < 2) {
      setTracks([]);
      setSearched(false);
      return;
    }
    debounce.current = window.setTimeout(() => void run(value), 350);
  }

  async function run(value: string) {
    setLoading(true);
    setErr(null);
    try {
      const res = await api.search(value);
      setTracks(res.tracks);
      setSearched(true);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Search failed.');
    } finally {
      setLoading(false);
    }
  }

  async function request(track: TrackDTO) {
    try {
      await api.createRequest(track.id);
      show(`Requested “${track.title}” 🎉`);
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) show('That song is already in the queue.');
      else if (e instanceof ApiError && e.status === 423) show('Requests are paused right now.');
      else show(e instanceof Error ? e.message : 'Could not request that song.');
    }
  }

  return (
    <div className="stack">
      {config?.requestsLocked && (
        <Notice kind="info">Requests are paused right now — check back soon.</Notice>
      )}
      <div className="card">
        <div className="section-title">Hi {session?.nickname ?? 'there'} — find a song</div>
        <div className="search-row">
          <input
            className="input"
            value={q}
            placeholder="Search songs or artists…"
            onChange={(e) => onChange(e.target.value)}
            autoFocus
          />
          <button className="btn btn-outline" onClick={() => navigate('/queue')}>
            Queue
          </button>
        </div>
      </div>

      {loading && (
        <div className="center" style={{ padding: 20 }}>
          <Spinner />
        </div>
      )}
      {err && <Notice kind="error">{err}</Notice>}
      {!loading && searched && tracks.length === 0 && !err && (
        <Notice kind="info">Couldn’t find that song — try another search.</Notice>
      )}

      <div className="stack">
        {tracks.map((t) => (
          <TrackRow key={t.id} track={t} onRequest={request} />
        ))}
      </div>
      {toast}
    </div>
  );
}
