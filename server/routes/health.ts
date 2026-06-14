import type { FastifyInstance } from 'fastify';
import { dbHealthy } from '../db/pool';
import { spotifyHealthy } from '../spotify';

/**
 * Liveness  → GET /api/health : 200 while the process is up (reports deps).
 * Readiness → GET /api/ready  : 503 when the database is unreachable.
 */
export async function healthRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/health', async () => {
    const [db, spotify] = await Promise.all([dbHealthy(), spotifyHealthy()]);
    return { status: 'ok', db, spotify, time: new Date().toISOString() };
  });

  app.get('/api/ready', async (_req, reply) => {
    const db = await dbHealthy();
    if (!db) {
      reply.code(503);
      return { status: 'not-ready', db };
    }
    return { status: 'ready', db };
  });
}
