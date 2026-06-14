import type { FastifyReply, FastifyRequest } from 'fastify';
import { getConfig } from '../config';

/**
 * Admin guard — requires BOTH conditions (defence in depth):
 *   1. the client is on an admin-capable subnet (ADMIN_SUBNETS), AND
 *   2. a verified Keycloak OIDC session with the admin group/role.
 *
 * DEV_ADMIN_BYPASS=true (non-prod only) skips both for local development.
 */
export async function requireAdmin(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  const cfg = getConfig();
  if (cfg.devAdminBypass) return;

  if (cfg.adminRequireSubnet && !req.ctx?.isAdminSubnet) {
    reply.code(403).send({
      error: 'forbidden',
      message: 'Admin access is not available from this network.',
    });
    return reply;
  }

  const admin = req.session.get('admin');
  if (!admin?.isAdmin) {
    reply.code(401).send({
      error: 'unauthorized',
      message: 'Admin sign-in required.',
      loginUrl: '/auth/login',
    });
    return reply;
  }
}
