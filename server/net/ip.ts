import ipaddr from 'ipaddr.js';

/**
 * Pure source-IP helpers. No Fastify / config coupling so they are trivially
 * unit-testable (see test/ip.test.ts). The middleware layer (middleware/context.ts)
 * wires these to the request + config.
 */

/** Parse and normalise an address, unwrapping IPv4-mapped IPv6 (::ffff:a.b.c.d). */
export function parseIp(raw: string | undefined | null): string | null {
  if (!raw) return null;
  let s = raw.trim();
  if (!s) return null;
  // Strip a :port suffix only for bare IPv4 like "1.2.3.4:5678".
  if (s.includes('.') && s.includes(':') && !s.includes('::')) {
    s = s.split(':')[0];
  }
  if (!ipaddr.isValid(s)) return null;
  let addr = ipaddr.parse(s);
  if (addr.kind() === 'ipv6') {
    const v6 = addr as ipaddr.IPv6;
    if (v6.isIPv4MappedAddress()) addr = v6.toIPv4Address();
  }
  return addr.toString();
}

/** True if `ip` falls within any of the given CIDR ranges. */
export function ipInCidrs(ip: string | null, cidrs: string[]): boolean {
  const parsed = parseIp(ip);
  if (!parsed) return false;
  const addr = ipaddr.parse(parsed);
  for (const cidr of cidrs) {
    const range = parseCidr(cidr);
    if (!range) continue;
    if (addr.kind() !== range[0].kind()) continue; // don't compare v4 vs v6
    try {
      if (addr.match(range)) return true;
    } catch {
      /* mismatched kinds already guarded; ignore */
    }
  }
  return false;
}

function parseCidr(cidr: string): [ipaddr.IPv4 | ipaddr.IPv6, number] | null {
  try {
    const slash = cidr.includes('/');
    if (!slash) {
      // bare IP → /32 or /128
      const a = ipaddr.parse(cidr.trim());
      return [a, a.kind() === 'ipv6' ? 128 : 32];
    }
    return ipaddr.parseCIDR(cidr.trim()) as [ipaddr.IPv4 | ipaddr.IPv6, number];
  } catch {
    return null;
  }
}

/**
 * Determine the real client IP behind trusted proxies.
 *
 * - `remoteAddr` is the immediate TCP peer (req.socket.remoteAddress).
 * - If the peer is NOT a trusted proxy, X-Forwarded-For is ignored entirely
 *   (a client cannot spoof its way past the gate).
 * - If the peer IS trusted, walk X-Forwarded-For right→left and return the
 *   first address that is not itself a trusted proxy.
 */
export function getClientIp(
  remoteAddr: string | undefined,
  xForwardedFor: string | undefined,
  trustedProxySubnets: string[],
): string | null {
  const remote = parseIp(remoteAddr);
  if (!remote) return null;
  if (!ipInCidrs(remote, trustedProxySubnets)) {
    return remote; // direct, untrusted connection — trust only the socket
  }
  const chain = (xForwardedFor ?? '')
    .split(',')
    .map((s) => parseIp(s))
    .filter((s): s is string => Boolean(s));
  for (let i = chain.length - 1; i >= 0; i--) {
    if (!ipInCidrs(chain[i], trustedProxySubnets)) return chain[i];
  }
  // Whole chain (and peer) are trusted proxies; best guess is the left-most hop.
  return chain.length > 0 ? chain[0] : remote;
}
