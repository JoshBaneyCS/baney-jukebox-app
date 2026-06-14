import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { getConfig } from '../config';
import { requireAdmin } from '../middleware/requireAdmin';
import { addToQueue, getTrack, skipCurrent } from '../spotify';
import * as requests from '../services/requests';
import { setRequestsLocked } from '../services/settings';
import type { RequestStatus } from '../types';

/**
 * Admin moderation API. Every route is gated by `requireAdmin` (admin subnet +
 * Keycloak OIDC session). Mounted under /api/admin/*.
 */
export async function adminRoutes(app: FastifyInstance): Promise<void> {
  const cfg = getConfig();

  app.addHook('preHandler', requireAdmin);

  app.get('/api/admin/me', async (req) => {
    const admin = req.session.get('admin');
    return {
      authenticated: true,
      name: admin?.name ?? 'admin',
      isAdmin: true,
      devBypass: cfg.devAdminBypass,
    };
  });

  const listSchema = z.object({
    status: z
      .enum(['pending', 'approved', 'rejected', 'queued', 'played', 'skipped'])
      .optional(),
  });
  app.get('/api/admin/requests', async (req) => {
    const { status } = listSchema.parse(req.query);
    return { items: await requests.listForAdmin(status as RequestStatus | undefined) };
  });

  // Approve → mark approved, then attempt to add to the Spotify queue.
  app.post('/api/admin/requests/:id/approve', async (req, reply) => {
    const id = (req.params as { id: string }).id;
    const existing = await requests.getById(id);
    if (!existing) {
      reply.code(404);
      return { error: 'not_found', message: 'Request not found.' };
    }
    await requests.setStatus(id, 'approved');
    const queue = await addToQueue(existing.track.uri);
    const finalStatus: RequestStatus = queue.added || queue.fallback ? 'queued' : 'approved';
    const updated = await requests.setStatus(id, finalStatus);
    return { request: updated, queue };
  });

  app.post('/api/admin/requests/:id/reject', async (req, reply) => {
    const id = (req.params as { id: string }).id;
    const updated = await requests.setStatus(id, 'rejected');
    if (!updated) {
      reply.code(404);
      return { error: 'not_found', message: 'Request not found.' };
    }
    return { request: updated };
  });

  // Admin direct add-to-queue (bypasses the request flow).
  const addSchema = z.object({ trackId: z.string().min(1).max(40) });
  app.post('/api/admin/queue/add', async (req, reply) => {
    const parsed = addSchema.safeParse(req.body);
    if (!parsed.success) {
      reply.code(400);
      return { error: 'invalid', message: 'Provide a trackId.' };
    }
    const track = await getTrack(parsed.data.trackId).catch(() => null);
    if (!track) {
      reply.code(404);
      return { error: 'not_found', message: 'Track not found.' };
    }
    const queue = await addToQueue(track.uri);
    // Best-effort record for visibility; ignore duplicates.
    try {
      const created = await requests.createRequest({
        track,
        requestedBy: 'Host',
        requesterIp: req.ctx.clientIp,
      });
      if (queue.added || queue.fallback) await requests.setStatus(created.id, 'queued');
    } catch {
      /* duplicate or already present — fine */
    }
    return { track, queue };
  });

  app.post('/api/admin/playback/skip', async () => {
    const result = await skipCurrent();
    return result;
  });

  app.post('/api/admin/lock', async () => {
    const settings = await setRequestsLocked(true);
    return { ok: true, ...settings };
  });

  app.post('/api/admin/unlock', async () => {
    const settings = await setRequestsLocked(false);
    return { ok: true, ...settings };
  });

  app.post('/api/admin/queue/clear', async () => {
    const cleared = await requests.clearPending();
    return { ok: true, cleared };
  });
}
