import type { FastifyReply, FastifyRequest } from 'fastify';
import { getConfig } from '../config';

/**
 * Gate song requests behind music-rules/TOS acceptance when REQUIRE_MUSIC_TOS
 * is on. Acceptance is stored in the session (set via POST /api/tos/accept).
 */
export async function requireMusicTosAccepted(
  req: FastifyRequest,
  reply: FastifyReply,
): Promise<void> {
  const cfg = getConfig();
  if (!cfg.requireMusicTos) return;
  if (req.session.get('tosAccepted')) return;
  reply.code(403).send({
    error: 'tos_required',
    message: 'Please accept the music request rules before requesting a song.',
  });
  return reply;
}
