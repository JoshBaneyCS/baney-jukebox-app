import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { getConfig } from '../config';
import { randomToken } from '../auth/oidc';
import { requireMusicTosAccepted } from '../middleware/tos';
import {
  addToQueue,
  getCurrentPlaybackCached,
  getPlaybackQueueCached,
  getTrack,
  searchTracks,
} from '../spotify';
import * as requests from '../services/requests';
import { DuplicateRequestError } from '../services/requests';
import { getSettings } from '../services/settings';
import type { PublicConfigDTO } from '../types';

function ensureVoterId(req: FastifyRequest): string {
  let id = req.session.get('voterId');
  if (!id) {
    id = randomToken(16);
    req.session.set('voterId', id);
  }
  return id;
}

function sanitizeNickname(raw: string): string {
  // Strip ASCII control characters, collapse whitespace, cap at 30 chars.
  return raw
    .replace(/[\u0000-\u001F\u007F]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 30);
}

function errMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

async function safePlayback(req: FastifyRequest) {
  try {
    return await getCurrentPlaybackCached();
  } catch (err) {
    req.log.warn({ err: errMessage(err) }, 'playback fetch failed');
    return { track: null, isPlaying: false, progressMs: 0, deviceName: null };
  }
}

export async function publicRoutes(app: FastifyInstance): Promise<void> {
  const cfg = getConfig();

  // Public, non-secret config + branding for the SPA.
  app.get('/api/config', async (req): Promise<PublicConfigDTO> => {
    const settings = await getSettings();
    return {
      eventName: cfg.event.name,
      eventFullName: cfg.event.fullName,
      guestDomain: cfg.domains.guest,
      allowExplicit: cfg.allowExplicit,
      requireMusicTos: cfg.requireMusicTos,
      requestsLocked: settings.requestsLocked,
      adminCapable: cfg.devAdminBypass || req.ctx.hostRole === 'admin' || req.ctx.isAdminSubnet,
    };
  });

  // Guest session state (nickname + TOS acceptance).
  app.get('/api/session', async (req) => ({
    nickname: req.session.get('nickname') ?? null,
    tosAccepted: Boolean(req.session.get('tosAccepted')),
  }));

  app.post('/api/tos/accept', async (req) => {
    req.session.set('tosAccepted', true);
    return { ok: true };
  });

  const nicknameSchema = z.object({ nickname: z.string().min(1).max(40) });
  app.post('/api/session/nickname', async (req, reply) => {
    const parsed = nicknameSchema.safeParse(req.body);
    const nickname = parsed.success ? sanitizeNickname(parsed.data.nickname) : '';
    if (!nickname) {
      reply.code(400);
      return { error: 'invalid', message: 'Please enter a display name.' };
    }
    req.session.set('nickname', nickname);
    ensureVoterId(req);
    return { ok: true, nickname };
  });

  // Spotify search (read-only; guests never touch Spotify auth).
  const searchSchema = z.object({ q: z.string().min(1).max(100) });
  app.get('/api/spotify/search', async (req, reply) => {
    const parsed = searchSchema.safeParse(req.query);
    if (!parsed.success) {
      reply.code(400);
      return { error: 'invalid', message: 'Enter something to search for.' };
    }
    try {
      const tracks = await searchTracks(parsed.data.q);
      return { tracks };
    } catch (err) {
      req.log.error({ err: errMessage(err) }, 'spotify search failed');
      reply.code(502);
      return { error: 'spotify_unavailable', message: 'Search is temporarily unavailable. Try again.' };
    }
  });

  // Now playing + upcoming queue.
  app.get('/api/playback/current', async (req) => ({ nowPlaying: await safePlayback(req) }));

  app.get('/api/queue', async (req) => {
    // Reconcile against Spotify's live queue so songs that already played drop
    // off the "up next" list (keeps the queue view + TV accurate/self-clearing).
    try {
      const pq = await getPlaybackQueueCached();
      const active = new Set(
        [pq.currentUri, ...pq.upcomingUris].filter((u): u is string => Boolean(u)),
      );
      await requests.reconcilePlayed(active);
    } catch (err) {
      req.log.warn({ err: errMessage(err) }, 'queue reconcile failed');
    }
    const [nowPlaying, items] = await Promise.all([safePlayback(req), requests.listVisible()]);
    return { nowPlaying, items };
  });

  // Create a song request.
  const requestSchema = z.object({ trackId: z.string().min(1).max(40) });
  app.post('/api/requests', { preHandler: requireMusicTosAccepted }, async (req, reply) => {
    const settings = await getSettings();
    if (settings.requestsLocked) {
      reply.code(423);
      return { error: 'locked', message: 'Requests are paused for now. Check back soon.' };
    }
    const parsed = requestSchema.safeParse(req.body);
    if (!parsed.success) {
      reply.code(400);
      return { error: 'invalid', message: 'Pick a song to request.' };
    }

    // Verify the track server-side — never trust client-supplied metadata.
    const track = await getTrack(parsed.data.trackId).catch(() => null);
    if (!track) {
      reply.code(404);
      return { error: 'not_found', message: "Couldn't find that song — try another search." };
    }
    if (track.explicit && !cfg.allowExplicit) {
      reply.code(400);
      return { error: 'explicit', message: 'That song is marked explicit and is not allowed.' };
    }

    const requestedBy = req.session.get('nickname') || 'Guest';
    const voterId = ensureVoterId(req);
    try {
      const created = await requests.createRequest({
        track,
        requestedBy,
        requesterIp: req.ctx.clientIp,
      });
      let result = (await requests.upvote(created.id, voterId)) ?? created;
      // Auto-approve mode: push straight to the Spotify queue, no admin step.
      if (cfg.autoApprove) {
        const queue = await addToQueue(result.track.uri);
        const status = queue.added || queue.fallback ? 'queued' : 'approved';
        result = (await requests.setStatus(result.id, status)) ?? result;
      }
      reply.code(201);
      return { request: result };
    } catch (err) {
      if (err instanceof DuplicateRequestError) {
        reply.code(409);
        return { error: 'duplicate', message: 'This song is already in the queue.', request: err.existing };
      }
      throw err;
    }
  });

  // Upvote.
  app.post('/api/requests/:id/upvote', async (req, reply) => {
    const id = (req.params as { id: string }).id;
    const voterId = ensureVoterId(req);
    const updated = await requests.upvote(id, voterId);
    if (!updated) {
      reply.code(404);
      return { error: 'not_found', message: 'That request is no longer available.' };
    }
    return { request: updated };
  });
}
