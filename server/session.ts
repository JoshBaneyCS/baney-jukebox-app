import { createHash } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import secureSession from '@fastify/secure-session';
import { getConfig } from './config';

/**
 * Encrypted, signed cookie session via @fastify/secure-session. The 32-byte key
 * is derived from SESSION_SECRET. Holds the guest's nickname + TOS acceptance +
 * stable voter id, and (for admins) the verified Keycloak identity.
 */

export interface AdminSession {
  sub: string;
  name: string;
  isAdmin: boolean;
  idToken: string;
}

declare module '@fastify/secure-session' {
  interface SessionData {
    voterId: string;
    nickname: string;
    tosAccepted: boolean;
    admin: AdminSession;
    // transient OIDC flow state
    oauthState: string;
    oauthNonce: string;
  }
}

export async function registerSession(app: FastifyInstance): Promise<void> {
  const cfg = getConfig();
  const key = createHash('sha256').update(cfg.sessionSecret).digest(); // 32 bytes
  await app.register(secureSession, {
    key,
    cookieName: 'bfj_session',
    cookie: {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      // MUST be false: the guest host http://music.baney is HTTP-only, and
      // browsers drop `Secure` cookies on HTTP, so the session would never
      // persist (the request flow would loop). Cookies are host-scoped, and the
      // admin/public hosts are HTTPS-only, so this is safe.
      secure: false,
      maxAge: 60 * 60 * 12, // 12h
    },
  });
}
