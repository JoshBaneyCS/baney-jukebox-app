import type { FastifyInstance, FastifyRequest } from 'fastify';
import { getConfig } from '../config';
import { getClientIp, ipInCidrs } from '../net/ip';

/**
 * Per-request network context: the real client IP (trusted-proxy aware), which
 * host was used, and whether the client sits on a guest or admin subnet.
 *
 * This is computed once in an onRequest hook and read by route guards. It is
 * DEFENCE IN DEPTH — never the only control. The UniFi firewall is the primary
 * barrier between the guest VLAN and the admin host.
 */

export type HostRole = 'admin' | 'public' | 'guest' | 'other';

export interface RequestContext {
  clientIp: string | null;
  host: string;
  hostRole: HostRole;
  isAdminSubnet: boolean;
  isGuestSubnet: boolean;
}

declare module 'fastify' {
  interface FastifyRequest {
    ctx: RequestContext;
  }
}

export function hostFromRequest(req: FastifyRequest): string {
  const raw = (req.hostname || (req.headers.host ?? '')).toString();
  return raw.split(':')[0].trim().toLowerCase();
}

export function resolveHostRole(host: string, domains: ReturnType<typeof getConfig>['domains']): HostRole {
  if (host === domains.admin) return 'admin';
  if (host === domains.public) return 'public';
  if (host === domains.guest) return 'guest';
  return 'other';
}

export function buildContext(req: FastifyRequest): RequestContext {
  const cfg = getConfig();
  const clientIp = getClientIp(
    req.socket.remoteAddress ?? undefined,
    req.headers['x-forwarded-for'] as string | undefined,
    cfg.net.trustedProxySubnets,
  );
  const host = hostFromRequest(req);
  return {
    clientIp,
    host,
    hostRole: resolveHostRole(host, cfg.domains),
    isAdminSubnet: ipInCidrs(clientIp, cfg.net.adminSubnets),
    isGuestSubnet: ipInCidrs(clientIp, cfg.net.guestSubnets),
  };
}

export function registerContext(app: FastifyInstance): void {
  app.decorateRequest('ctx', null as unknown as RequestContext);
  app.addHook('onRequest', async (req) => {
    req.ctx = buildContext(req);
  });
}
