/** Typed API client. DTOs mirror the server's server/types.ts. */

export type RequestStatus =
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'queued'
  | 'played'
  | 'skipped';

export interface TrackDTO {
  id: string;
  uri: string;
  title: string;
  artist: string;
  album: string;
  albumArtUrl: string | null;
  durationMs: number;
  explicit: boolean;
}

export interface RequestDTO {
  id: string;
  status: RequestStatus;
  voteCount: number;
  requestedBy: string;
  track: TrackDTO;
  createdAt: string;
}

export interface NowPlayingDTO {
  track: TrackDTO | null;
  isPlaying: boolean;
  progressMs: number;
  deviceName: string | null;
}

export interface PublicConfig {
  eventName: string;
  eventFullName: string;
  guestDomain: string;
  allowExplicit: boolean;
  requireMusicTos: boolean;
  requestsLocked: boolean;
  adminCapable: boolean;
}

export interface SessionState {
  nickname: string | null;
  tosAccepted: boolean;
}

export interface QueueResult {
  added: boolean;
  fallback: boolean;
  noDevice: boolean;
  error?: string;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string,
    readonly body?: any,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

async function req<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...(init.headers ?? {}) },
    ...init,
  });
  const text = await res.text();
  let body: any = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }
  if (!res.ok) {
    const message =
      (body && typeof body === 'object' && body.message) || `Request failed (${res.status})`;
    const code = body && typeof body === 'object' ? body.error : undefined;
    throw new ApiError(res.status, message, code, body);
  }
  return body as T;
}

export const api = {
  // public
  getConfig: () => req<PublicConfig>('/api/config'),
  getSession: () => req<SessionState>('/api/session'),
  acceptTos: () => req<{ ok: true }>('/api/tos/accept', { method: 'POST', body: '{}' }),
  setNickname: (nickname: string) =>
    req<{ ok: true; nickname: string }>('/api/session/nickname', {
      method: 'POST',
      body: JSON.stringify({ nickname }),
    }),
  search: (q: string) =>
    req<{ tracks: TrackDTO[] }>(`/api/spotify/search?q=${encodeURIComponent(q)}`),
  getQueue: () => req<{ nowPlaying: NowPlayingDTO; items: RequestDTO[] }>('/api/queue'),
  getPlayback: () => req<{ nowPlaying: NowPlayingDTO }>('/api/playback/current'),
  createRequest: (trackId: string) =>
    req<{ request: RequestDTO }>('/api/requests', {
      method: 'POST',
      body: JSON.stringify({ trackId }),
    }),
  upvote: (id: string) =>
    req<{ request: RequestDTO }>(`/api/requests/${id}/upvote`, { method: 'POST', body: '{}' }),

  // admin
  adminMe: () => req<{ authenticated: true; name: string; devBypass: boolean }>('/api/admin/me'),
  adminList: (status?: RequestStatus) =>
    req<{ items: RequestDTO[] }>(`/api/admin/requests${status ? `?status=${status}` : ''}`),
  approve: (id: string) =>
    req<{ request: RequestDTO; queue: QueueResult }>(`/api/admin/requests/${id}/approve`, {
      method: 'POST',
      body: '{}',
    }),
  reject: (id: string) =>
    req<{ request: RequestDTO }>(`/api/admin/requests/${id}/reject`, { method: 'POST', body: '{}' }),
  skip: () => req<{ ok: boolean; noDevice: boolean; error?: string }>('/api/admin/playback/skip', { method: 'POST', body: '{}' }),
  lock: () => req<{ ok: true; requestsLocked: boolean }>('/api/admin/lock', { method: 'POST', body: '{}' }),
  unlock: () => req<{ ok: true; requestsLocked: boolean }>('/api/admin/unlock', { method: 'POST', body: '{}' }),
  clearQueue: () => req<{ ok: true; cleared: number }>('/api/admin/queue/clear', { method: 'POST', body: '{}' }),
};
