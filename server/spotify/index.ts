import { getConfig } from '../config';
import type { NowPlayingDTO, TrackDTO } from '../types';
import { spotifyFetch, SpotifyError } from './client';

/** Raw Spotify track shape (subset we use). */
export interface SpotifyTrack {
  id: string;
  uri: string;
  name: string;
  duration_ms: number;
  explicit: boolean;
  artists?: { name: string }[];
  album?: { name?: string; images?: { url: string }[] };
}

/** Map a raw Spotify track to our DTO. Pure — unit tested. */
export function mapTrack(t: SpotifyTrack): TrackDTO {
  return {
    id: t.id,
    uri: t.uri,
    title: t.name,
    artist: (t.artists ?? []).map((a) => a.name).join(', ') || 'Unknown artist',
    album: t.album?.name ?? '',
    albumArtUrl: t.album?.images?.[0]?.url ?? null,
    durationMs: t.duration_ms ?? 0,
    explicit: Boolean(t.explicit),
  };
}

/** Drop explicit tracks when the event disallows them. Pure — unit tested. */
export function filterExplicit(tracks: TrackDTO[], allowExplicit: boolean): TrackDTO[] {
  return allowExplicit ? tracks : tracks.filter((t) => !t.explicit);
}

// Spotify caps the search `limit` at 10 for apps in Development mode
// ("Invalid limit" 400 above that). 10 results is plenty for the guest UI.
const MAX_SEARCH_LIMIT = 10;

export async function searchTracks(query: string, limit = MAX_SEARCH_LIMIT): Promise<TrackDTO[]> {
  const cfg = getConfig();
  const q = query.trim();
  if (!q) return [];
  const params = new URLSearchParams({
    q,
    type: 'track',
    market: cfg.spotify.market,
    limit: String(Math.min(Math.max(limit, 1), MAX_SEARCH_LIMIT)),
  });
  const res = await spotifyFetch(`/search?${params.toString()}`);
  if (!res.ok) {
    throw new SpotifyError(`search failed (${res.status})`, res.status, res.json);
  }
  const body = res.json as { tracks?: { items?: SpotifyTrack[] } };
  const tracks = (body.tracks?.items ?? []).map(mapTrack);
  return filterExplicit(tracks, cfg.allowExplicit);
}

/** Fetch a single track by id — used to verify client-submitted track ids. */
export async function getTrack(trackId: string): Promise<TrackDTO | null> {
  const cfg = getConfig();
  if (!/^[A-Za-z0-9]{1,40}$/.test(trackId)) return null;
  const params = new URLSearchParams({ market: cfg.spotify.market });
  const res = await spotifyFetch(`/tracks/${trackId}?${params.toString()}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new SpotifyError(`getTrack failed (${res.status})`, res.status, res.json);
  return mapTrack(res.json as SpotifyTrack);
}

export async function getCurrentPlayback(): Promise<NowPlayingDTO> {
  const res = await spotifyFetch('/me/player');
  if (res.status === 204 || res.json == null) {
    return { track: null, isPlaying: false, progressMs: 0, deviceName: null };
  }
  if (!res.ok) {
    throw new SpotifyError(`playback failed (${res.status})`, res.status, res.json);
  }
  const body = res.json as {
    is_playing?: boolean;
    progress_ms?: number;
    item?: SpotifyTrack | null;
    device?: { name?: string };
  };
  return {
    track: body.item ? mapTrack(body.item) : null,
    isPlaying: Boolean(body.is_playing),
    progressMs: body.progress_ms ?? 0,
    deviceName: body.device?.name ?? null,
  };
}

export interface QueueResult {
  added: boolean;
  fallback: boolean;
  noDevice: boolean;
  error?: string;
}

/**
 * Add a track to the active playback queue. If there is no active device, or
 * the queue call fails, fall back to appending to the configured playlist (if
 * any). Returns a structured result the admin UI can act on.
 */
export async function addToQueue(uri: string): Promise<QueueResult> {
  const cfg = getConfig();
  const params = new URLSearchParams({ uri });
  if (cfg.spotify.deviceId) params.set('device_id', cfg.spotify.deviceId);

  const res = await spotifyFetch(`/me/player/queue?${params.toString()}`, { method: 'POST' });

  if (res.ok || res.status === 204) {
    return { added: true, fallback: false, noDevice: false };
  }

  // 404 with reason NO_ACTIVE_DEVICE (or any 404) → no device to queue onto.
  const noDevice =
    res.status === 404 ||
    (typeof res.json === 'object' &&
      res.json !== null &&
      JSON.stringify(res.json).includes('NO_ACTIVE_DEVICE'));

  const fb = await tryFallbackAppend(uri);
  if (fb) {
    return {
      added: false,
      fallback: true,
      noDevice,
      error: noDevice ? 'No active Spotify device — added to fallback playlist instead.' : undefined,
    };
  }

  return {
    added: false,
    fallback: false,
    noDevice,
    error: noDevice
      ? 'No active Spotify device. Start playback on the host device, then try again.'
      : `Spotify queue add failed (${res.status}).`,
  };
}

async function tryFallbackAppend(uri: string): Promise<boolean> {
  const cfg = getConfig();
  if (!cfg.spotify.fallbackPlaylistId) return false;
  try {
    const res = await spotifyFetch(`/playlists/${cfg.spotify.fallbackPlaylistId}/tracks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ uris: [uri] }),
    });
    return res.ok || res.status === 201;
  } catch {
    return false;
  }
}

export async function skipCurrent(): Promise<{ ok: boolean; noDevice: boolean; error?: string }> {
  const cfg = getConfig();
  const params = new URLSearchParams();
  if (cfg.spotify.deviceId) params.set('device_id', cfg.spotify.deviceId);
  const qs = params.toString();
  const res = await spotifyFetch(`/me/player/next${qs ? `?${qs}` : ''}`, { method: 'POST' });
  if (res.ok || res.status === 204) return { ok: true, noDevice: false };
  const noDevice = res.status === 404;
  return {
    ok: false,
    noDevice,
    error: noDevice
      ? 'No active Spotify device to skip on.'
      : `Skip failed (${res.status}).`,
  };
}

// Short cache so guest polling of /api/queue doesn't hammer the Spotify API.
let playbackCache: { value: NowPlayingDTO; at: number } | null = null;
export async function getCurrentPlaybackCached(ttlMs = 3000): Promise<NowPlayingDTO> {
  if (playbackCache && Date.now() - playbackCache.at < ttlMs) return playbackCache.value;
  const value = await getCurrentPlayback();
  playbackCache = { value, at: Date.now() };
  return value;
}

export interface PlaybackQueue {
  currentUri: string | null;
  upcomingUris: string[];
}

/** Spotify's live playback queue (currently playing + what's actually next). */
export async function getPlaybackQueue(): Promise<PlaybackQueue> {
  const res = await spotifyFetch('/me/player/queue');
  if (!res.ok || res.json == null) return { currentUri: null, upcomingUris: [] };
  const body = res.json as {
    currently_playing?: { uri?: string } | null;
    queue?: { uri?: string }[];
  };
  return {
    currentUri: body.currently_playing?.uri ?? null,
    upcomingUris: (body.queue ?? []).map((t) => t.uri).filter((u): u is string => Boolean(u)),
  };
}

let queueCache: { value: PlaybackQueue; at: number } | null = null;
export async function getPlaybackQueueCached(ttlMs = 5000): Promise<PlaybackQueue> {
  if (queueCache && Date.now() - queueCache.at < ttlMs) return queueCache.value;
  const value = await getPlaybackQueue().catch(() => ({ currentUri: null, upcomingUris: [] }));
  queueCache = { value, at: Date.now() };
  return value;
}

/** Lightweight health check for /api/health — does a token refresh succeed? */
export async function spotifyHealthy(): Promise<boolean> {
  try {
    const { getAccessToken } = await import('./client');
    await getAccessToken();
    return true;
  } catch {
    return false;
  }
}
