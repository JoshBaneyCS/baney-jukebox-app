import { getConfig } from '../config';

/**
 * Spotify token manager + low-level fetch wrapper.
 *
 * Uses the host/admin account's long-lived refresh token (server-side only —
 * never exposed to clients) to mint short-lived access tokens via the
 * refresh_token grant, caches them in memory, and refreshes ~30s before expiry.
 * On a 401 it force-refreshes once and retries.
 */

const TOKEN_URL = 'https://accounts.spotify.com/api/token';
const API_BASE = 'https://api.spotify.com/v1';

interface CachedToken {
  accessToken: string;
  expiresAt: number; // epoch ms
}

let cache: CachedToken | null = null;
let inflight: Promise<string> | null = null;

export class SpotifyError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body?: unknown,
  ) {
    super(message);
    this.name = 'SpotifyError';
  }
}

async function refreshAccessToken(): Promise<string> {
  const cfg = getConfig();
  const basic = Buffer.from(`${cfg.spotify.clientId}:${cfg.spotify.clientSecret}`).toString(
    'base64',
  );
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basic}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: cfg.spotify.refreshToken,
    }),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new SpotifyError(
      `token refresh failed (${res.status})`,
      res.status,
      safeJson(text),
    );
  }

  const data = (await res.json()) as { access_token: string; expires_in: number };
  cache = {
    accessToken: data.access_token,
    expiresAt: Date.now() + data.expires_in * 1000 - 30_000,
  };
  return cache.accessToken;
}

export async function getAccessToken(forceRefresh = false): Promise<string> {
  if (!forceRefresh && cache && Date.now() < cache.expiresAt) {
    return cache.accessToken;
  }
  if (!inflight) {
    inflight = refreshAccessToken().finally(() => {
      inflight = null;
    });
  }
  return inflight;
}

export interface SpotifyResponse {
  status: number;
  ok: boolean;
  json: unknown;
}

/**
 * Authenticated request to the Spotify Web API. Returns the raw status + parsed
 * body (callers interpret status codes such as 204 / 404 themselves) and only
 * throws for unexpected/transport failures.
 */
export async function spotifyFetch(
  path: string,
  init: RequestInit = {},
  retryOn401 = true,
): Promise<SpotifyResponse> {
  const token = await getAccessToken();
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init.headers ?? {}),
    },
  });

  if (res.status === 401 && retryOn401) {
    await getAccessToken(true);
    return spotifyFetch(path, init, false);
  }

  let json: unknown = null;
  if (res.status !== 204) {
    const text = await res.text().catch(() => '');
    json = safeJson(text);
  }
  return { status: res.status, ok: res.ok, json };
}

function safeJson(text: string): unknown {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/** Test/teardown helper. */
export function _resetTokenCache(): void {
  cache = null;
  inflight = null;
}
