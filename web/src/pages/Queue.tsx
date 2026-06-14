import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, type NowPlayingDTO, type RequestDTO } from '../lib/api';
import { useApp } from '../lib/app-context';
import { nextRequestStep } from '../lib/flow';
import { NowPlaying } from '../components/NowPlaying';
import { QueueItem } from '../components/QueueItem';
import { Spinner, useToast } from '../components/ui';

export function Queue() {
  const { config, session } = useApp();
  const navigate = useNavigate();
  const { node: toast, show } = useToast();
  const [now, setNow] = useState<NowPlayingDTO | null>(null);
  const [items, setItems] = useState<RequestDTO[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const res = await api.getQueue();
      setNow(res.nowPlaying);
      setItems(res.items);
    } catch {
      /* keep last good state on transient errors */
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const t = window.setInterval(load, 4000);
    return () => window.clearInterval(t);
  }, [load]);

  async function upvote(id: string) {
    // optimistic bump
    setItems((prev) => prev.map((r) => (r.id === id ? { ...r, voteCount: r.voteCount + 1 } : r)));
    try {
      await api.upvote(id);
      await load();
    } catch {
      show('Could not register your vote.');
      await load();
    }
  }

  return (
    <div className="stack">
      <NowPlaying now={now} />

      <button
        className="btn btn-primary btn-block"
        onClick={() => navigate(nextRequestStep(config, session))}
      >
        ★ Request a Song
      </button>

      <div className="section-title">Up next</div>
      {loading ? (
        <div className="center" style={{ padding: 20 }}>
          <Spinner />
        </div>
      ) : items.length === 0 ? (
        <div className="card center muted">No songs in the queue yet — be the first to request one!</div>
      ) : (
        <div className="stack">
          {items.map((r) => (
            <QueueItem key={r.id} request={r} onUpvote={upvote} />
          ))}
        </div>
      )}
      {toast}
    </div>
  );
}
