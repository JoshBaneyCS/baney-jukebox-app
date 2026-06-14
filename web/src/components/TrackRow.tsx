import { useState } from 'react';
import type { TrackDTO } from '../lib/api';

export function TrackRow({
  track,
  onRequest,
}: {
  track: TrackDTO;
  onRequest: (track: TrackDTO) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);

  async function handle() {
    setBusy(true);
    try {
      await onRequest(track);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="track">
      {track.albumArtUrl ? <img className="art" src={track.albumArtUrl} alt="" /> : <div className="art" />}
      <div className="meta">
        <div className="title">
          {track.title}{' '}
          {track.explicit && <span className="badge explicit">E</span>}
        </div>
        <div className="artist">{track.artist}</div>
      </div>
      <button className="btn btn-blue" disabled={busy} onClick={handle}>
        {busy ? '…' : 'Request'}
      </button>
    </div>
  );
}
