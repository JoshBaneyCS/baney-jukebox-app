import { randomBytes } from 'node:crypto';
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from 'jose';
import { getConfig } from '../config';

/**
 * Keycloak OIDC (Authorization Code flow), implemented directly against the
 * realm's discovery document + JWKS using `jose`. Confidential client
 * (client_secret_basic). The ID token signature, issuer, audience and nonce are
 * all verified before a session is granted.
 *
 * Admin authorisation = membership of OIDC_ADMIN_GROUP (Keycloak group or realm
 * role). This is layered ON TOP OF the admin-subnet guard (see requireAdmin).
 */

interface Discovery {
  authorization_endpoint: string;
  token_endpoint: string;
  jwks_uri: string;
  end_session_endpoint?: string;
}

export interface AdminIdentity {
  sub: string;
  name: string;
  isAdmin: boolean;
  idToken: string;
}

let discoveryCache: Discovery | null = null;
let jwks: ReturnType<typeof createRemoteJWKSet> | null = null;

async function discover(): Promise<Discovery> {
  if (discoveryCache) return discoveryCache;
  const cfg = getConfig();
  const url = `${cfg.oidc.issuerUrl}/.well-known/openid-configuration`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`OIDC discovery failed (${res.status}) at ${url}`);
  discoveryCache = (await res.json()) as Discovery;
  jwks = createRemoteJWKSet(new URL(discoveryCache.jwks_uri));
  return discoveryCache;
}

export function randomToken(bytes = 24): string {
  return randomBytes(bytes).toString('base64url');
}

export async function buildAuthorizationUrl(state: string, nonce: string): Promise<string> {
  const cfg = getConfig();
  const d = await discover();
  const params = new URLSearchParams({
    client_id: cfg.oidc.clientId,
    response_type: 'code',
    redirect_uri: cfg.oidc.redirectUri,
    scope: 'openid profile email',
    state,
    nonce,
    // Force the login form instead of silently reusing an existing Keycloak SSO
    // session — otherwise an admin with another Baneynet session gets logged in
    // as the wrong (non-admin) account.
    prompt: 'login',
  });
  return `${d.authorization_endpoint}?${params.toString()}`;
}

export async function exchangeCode(code: string, nonce: string): Promise<AdminIdentity> {
  const cfg = getConfig();
  const d = await discover();

  const basic = Buffer.from(`${cfg.oidc.clientId}:${cfg.oidc.clientSecret}`).toString('base64');
  const res = await fetch(d.token_endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basic}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: cfg.oidc.redirectUri,
    }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`OIDC token exchange failed (${res.status}): ${text}`);
  }
  const tokens = (await res.json()) as { id_token?: string };
  if (!tokens.id_token) throw new Error('OIDC response missing id_token');

  if (!jwks) await discover();
  const { payload } = await jwtVerify(tokens.id_token, jwks!, {
    issuer: cfg.oidc.issuerUrl,
    audience: cfg.oidc.clientId,
  });
  if (payload.nonce !== nonce) throw new Error('OIDC nonce mismatch');

  return {
    sub: String(payload.sub),
    name: extractName(payload),
    isAdmin: extractIsAdmin(payload, cfg.oidc.adminGroup),
    idToken: tokens.id_token,
  };
}

export async function buildLogoutUrl(idToken: string, postLogoutRedirect: string): Promise<string | null> {
  const d = await discover();
  if (!d.end_session_endpoint) return null;
  const params = new URLSearchParams({
    id_token_hint: idToken,
    post_logout_redirect_uri: postLogoutRedirect,
  });
  return `${d.end_session_endpoint}?${params.toString()}`;
}

function extractName(p: JWTPayload): string {
  return (
    (p.name as string) ||
    (p.preferred_username as string) ||
    (p.email as string) ||
    String(p.sub)
  );
}

/** Admin if the configured group/role appears in Keycloak `groups` or realm roles. */
export function extractIsAdmin(p: JWTPayload, adminGroup: string): boolean {
  const wanted = normalize(adminGroup);
  const groups = (p.groups as string[] | undefined) ?? [];
  if (groups.some((g) => normalize(g) === wanted)) return true;

  const realmRoles = ((p.realm_access as { roles?: string[] } | undefined)?.roles) ?? [];
  if (realmRoles.some((r) => normalize(r) === wanted)) return true;

  const resourceAccess = (p.resource_access as Record<string, { roles?: string[] }>) ?? {};
  for (const v of Object.values(resourceAccess)) {
    if ((v.roles ?? []).some((r) => normalize(r) === wanted)) return true;
  }
  return false;
}

/** Normalise "/jukebox-admins" and "jukebox-admins" to the same key. */
function normalize(g: string): string {
  return g.replace(/^\//, '').trim().toLowerCase();
}
