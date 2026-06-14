import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { getConfig } from '../config';
import { buildAuthorizationUrl, buildLogoutUrl, exchangeCode, randomToken } from '../auth/oidc';

/**
 * Keycloak OIDC login flow for admins. Login can only be INITIATED from an
 * admin-capable subnet, so guests cannot even start the flow.
 */
export async function authRoutes(app: FastifyInstance): Promise<void> {
  const cfg = getConfig();

  app.get('/auth/login', async (req, reply) => {
    // Dev shortcut — no Keycloak round-trip.
    if (cfg.devAdminBypass) {
      req.session.set('admin', { sub: 'dev', name: 'Dev Admin', isAdmin: true, idToken: '' });
      return reply.redirect('/admin');
    }

    if (cfg.adminRequireSubnet && !req.ctx.isAdminSubnet) {
      reply.code(403);
      return reply.send({ error: 'forbidden', message: 'Admin sign-in is not available from this network.' });
    }

    const state = randomToken();
    const nonce = randomToken();
    req.session.set('oauthState', state);
    req.session.set('oauthNonce', nonce);
    try {
      const url = await buildAuthorizationUrl(state, nonce);
      return reply.redirect(url);
    } catch (err) {
      req.log.error({ err: String(err) }, 'oidc authorize url failed');
      reply.code(502);
      return reply.send({ error: 'oidc_unavailable', message: 'Sign-in is temporarily unavailable.' });
    }
  });

  const callbackSchema = z.object({ code: z.string().optional(), state: z.string().optional() });
  app.get('/auth/callback', async (req, reply) => {
    const { code, state } = callbackSchema.parse(req.query);
    const expectedState = req.session.get('oauthState');
    const nonce = req.session.get('oauthNonce');
    req.session.set('oauthState', undefined as unknown as string);
    req.session.set('oauthNonce', undefined as unknown as string);

    if (!code || !state || !expectedState || state !== expectedState || !nonce) {
      reply.code(400);
      return reply.send({ error: 'invalid_state', message: 'Sign-in failed. Please try again.' });
    }

    try {
      const identity = await exchangeCode(code, nonce);
      if (!identity.isAdmin) {
        return reply.redirect('/admin?error=not_admin');
      }
      req.session.set('admin', {
        sub: identity.sub,
        name: identity.name,
        isAdmin: true,
        idToken: identity.idToken,
      });
      return reply.redirect('/admin');
    } catch (err) {
      req.log.error({ err: String(err) }, 'oidc callback failed');
      return reply.redirect('/admin?error=auth_failed');
    }
  });

  app.get('/auth/logout', async (req, reply) => {
    const admin = req.session.get('admin');
    req.session.delete();
    const origin = `${req.protocol}://${req.headers.host ?? cfg.domains.admin}/`;
    if (admin?.idToken && !cfg.devAdminBypass) {
      try {
        const url = await buildLogoutUrl(admin.idToken, origin);
        if (url) return reply.redirect(url);
      } catch {
        /* fall through to local redirect */
      }
    }
    return reply.redirect('/');
  });
}
