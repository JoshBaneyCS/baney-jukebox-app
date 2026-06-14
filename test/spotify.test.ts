import { describe, expect, it } from 'vitest';
import { filterExplicit, mapTrack, type SpotifyTrack } from '../server/spotify';

const raw: SpotifyTrack = {
  id: '4uLU6hMCjMI75M1A2tKUQC',
  uri: 'spotify:track:4uLU6hMCjMI75M1A2tKUQC',
  name: 'Never Gonna Give You Up',
  duration_ms: 213000,
  explicit: false,
  artists: [{ name: 'Rick Astley' }],
  album: { name: 'Whenever You Need Somebody', images: [{ url: 'https://i.scdn.co/image/abc' }] },
};

describe('mapTrack', () => {
  it('maps the Spotify shape to our DTO', () => {
    const t = mapTrack(raw);
    expect(t).toMatchObject({
      id: '4uLU6hMCjMI75M1A2tKUQC',
      uri: 'spotify:track:4uLU6hMCjMI75M1A2tKUQC',
      title: 'Never Gonna Give You Up',
      artist: 'Rick Astley',
      album: 'Whenever You Need Somebody',
      albumArtUrl: 'https://i.scdn.co/image/abc',
      durationMs: 213000,
      explicit: false,
    });
  });

  it('joins multiple artists and tolerates missing album art', () => {
    const t = mapTrack({ ...raw, artists: [{ name: 'A' }, { name: 'B' }], album: { name: 'X' } });
    expect(t.artist).toBe('A, B');
    expect(t.albumArtUrl).toBeNull();
  });
});

describe('filterExplicit', () => {
  const tracks = [mapTrack(raw), mapTrack({ ...raw, id: 'x', explicit: true })];
  it('drops explicit tracks when not allowed', () => {
    expect(filterExplicit(tracks, false)).toHaveLength(1);
  });
  it('keeps explicit tracks when allowed', () => {
    expect(filterExplicit(tracks, true)).toHaveLength(2);
  });
});
