import { useNavigate } from 'react-router-dom';
import { useApp } from '../lib/app-context';
import { nextRequestStep } from '../lib/flow';
import { Fireworks } from '../components/ui';

export function Landing() {
  const { config, session } = useApp();
  const navigate = useNavigate();

  return (
    <div className="stack">
      <section className="hero">
        <Fireworks />
        <div style={{ position: 'relative' }}>
          <div className="subtitle">{config?.eventFullName ?? '60th Annual 4th of July'}</div>
          <h1>Baney Family Jukebox</h1>
          <p className="muted" style={{ color: '#dbe5f4', margin: '8px 0 18px' }}>
            Pick the soundtrack for the party — search a song and request it.
          </p>
          <button
            className="btn btn-primary btn-lg btn-block"
            onClick={() => navigate(nextRequestStep(config, session))}
          >
            ★ Request a Song
          </button>
          <div className="stripe" />
        </div>
      </section>

      <div className="card center">
        <div className="section-title">How it works</div>
        <p className="muted" style={{ marginTop: 4 }}>
          Connected to the party Wi-Fi? Open{' '}
          <b>http://{config?.guestDomain ?? 'music.baney'}</b>, search for a song, and tap{' '}
          <b>Request</b>. The host approves songs and adds them to the speakers.
        </p>
        <button className="btn btn-outline btn-block" onClick={() => navigate('/queue')}>
          See what’s playing & up next
        </button>
      </div>
    </div>
  );
}
