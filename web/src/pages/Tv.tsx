import { useCallback, useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { api, type NowPlayingDTO, type RequestDTO } from '../lib/api';
import { useApp } from '../lib/app-context';

export function Tv() {
  const { config } = useApp();
  const [now, setNow] = useState<NowPlayingDTO | null>(null);
  const [items, setItems] = useState<RequestDTO[]>([]);

  const load = useCallback(async () => {
    try {
      const res = await api.getQueue();
      setNow(res.nowPlaying);
      setItems(res.items);
    } catch {
      /* keep last good */
    }
  }, []);

  useEffect(() => {
    void load();
    const t = window.setInterval(load, 5000);
    return () => window.clearInterval(t);
  }, [load]);

  const guestUrl = `http://${config?.guestDomain ?? 'music.baney'}`;
  const upNext = items.filter((r) => r.status === 'queued' || r.status === 'approved').slice(0, 4);
  const track = now?.track;

  return (
    <div className="tv">
      <header className="row" style={{ justifyContent: 'space-between' }}>
        <h1>
          <span style={{ color: 'var(--gold)' }}>★</span> Baney Family Jukebox
        </h1>
        <div className="tv-cta">{config?.eventFullName ?? '60th Annual 4th of July'}</div>
      </header>

      <section className="tv-now">
        {track?.albumArtUrl ? (
          <img className="art" src={track.albumArtUrl} alt="" />
        ) : (
          <div className="art" style={{ background: '#13294d', borderRadius: 18 }} />
        )}
        <div style={{ minWidth: 0 }}>
          <div style={{ color: 'var(--gold)', fontWeight: 800, letterSpacing: '0.08em' }}>
            {now?.isPlaying ? 'NOW PLAYING' : 'PAUSED'}
          </div>
          <div className="tv-title">{track?.title ?? 'Waiting for the next song…'}</div>
          <div className="tv-artist">{track?.artist ?? ''}</div>

          <div className="tv-next" style={{ marginTop: '3vh' }}>
            <div style={{ color: 'var(--gold)', fontWeight: 800 }}>UP NEXT</div>
            {upNext.length === 0 ? (
              <div className="row muted">Request a song to get the party started!</div>
            ) : (
              upNext.map((r) => (
                <div className="row" key={r.id}>
                  <span>♪ {r.track.title}</span>
                  <span style={{ color: '#9fb0cd' }}>— {r.track.artist}</span>
                </div>
              ))
            )}
          </div>
        </div>
      </section>

      <footer className="tv-foot">
        <div className="tv-cta">
          Request a song at <b>{config?.guestDomain ?? 'music.baney'}</b>
          <div style={{ fontSize: '1.6vw', color: '#9fb0cd', fontWeight: 600 }}>
            Join the party Wi-Fi, then scan →
          </div>
        </div>
        <div className="qr">
          <QRCodeSVG value={guestUrl} size={180} bgColor="#ffffff" fgColor="#0B1F3A" />
        </div>
      </footer>
      <div className="tv-credit">Built with love by Josh for the Baney Family</div>
    </div>
  );
}
