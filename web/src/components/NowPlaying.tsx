import type { NowPlayingDTO } from '../lib/api';

export function NowPlaying({ now }: { now: NowPlayingDTO | null }) {
  if (!now || !now.track) {
    return (
      <div className="now">
        <div className="art" />
        <div className="grow">
          <div className="label">Now Playing</div>
          <div style={{ fontWeight: 700 }}>Nothing playing right now</div>
          <div className="small" style={{ color: '#c9d6ea' }}>
            The host will start the music shortly.
          </div>
        </div>
      </div>
    );
  }
  const t = now.track;
  return (
    <div className="now">
      {t.albumArtUrl ? (
        <img className="art" src={t.albumArtUrl} alt="" />
      ) : (
        <div className="art" />
      )}
      <div className="grow" style={{ minWidth: 0 }}>
        <div className="label">{now.isPlaying ? 'Now Playing' : 'Paused'}</div>
        <div style={{ fontWeight: 800, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {t.title}
        </div>
        <div className="small" style={{ color: '#c9d6ea' }}>
          {t.artist}
        </div>
      </div>
    </div>
  );
}
