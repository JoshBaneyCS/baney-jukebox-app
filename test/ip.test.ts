import { describe, expect, it } from 'vitest';
import { getClientIp, ipInCidrs, parseIp } from '../server/net/ip';

const GUEST = ['10.36.110.0/23'];
const ADMIN = ['10.36.0.0/24', '100.64.0.0/10'];
const TRUSTED = ['10.42.0.0/16', '127.0.0.1/32', '::1/128'];

describe('parseIp', () => {
  it('normalises IPv4-mapped IPv6', () => {
    expect(parseIp('::ffff:10.36.110.5')).toBe('10.36.110.5');
  });
  it('strips a port from bare IPv4', () => {
    expect(parseIp('10.36.0.5:54321')).toBe('10.36.0.5');
  });
  it('rejects garbage', () => {
    expect(parseIp('not-an-ip')).toBeNull();
    expect(parseIp('')).toBeNull();
    expect(parseIp(undefined)).toBeNull();
  });
});

describe('ipInCidrs', () => {
  it('matches guest and admin subnets', () => {
    expect(ipInCidrs('10.36.110.42', GUEST)).toBe(true);
    expect(ipInCidrs('10.36.0.10', ADMIN)).toBe(true);
    expect(ipInCidrs('100.70.1.1', ADMIN)).toBe(true); // tailscale CGNAT
  });
  it('does not cross subnets', () => {
    expect(ipInCidrs('10.36.110.42', ADMIN)).toBe(false);
    expect(ipInCidrs('10.36.0.10', GUEST)).toBe(false);
  });
  it('never matches v4 against v6 ranges', () => {
    expect(ipInCidrs('10.36.0.10', ['::1/128'])).toBe(false);
  });
});

describe('getClientIp — trusted proxy / spoof prevention', () => {
  it('ignores X-Forwarded-For from an UNtrusted direct peer (guest cannot spoof admin)', () => {
    const ip = getClientIp('10.36.110.5', '10.36.0.9', TRUSTED);
    expect(ip).toBe('10.36.110.5');
    expect(ipInCidrs(ip, ADMIN)).toBe(false);
  });

  it('honours X-Forwarded-For when the peer IS a trusted proxy', () => {
    const ip = getClientIp('10.42.0.1', '10.36.0.9', TRUSTED);
    expect(ip).toBe('10.36.0.9');
    expect(ipInCidrs(ip, ADMIN)).toBe(true);
  });

  it('returns the first untrusted hop walking the XFF chain right→left', () => {
    const ip = getClientIp('10.42.0.1', '10.36.110.7, 10.42.0.9', TRUSTED);
    expect(ip).toBe('10.36.110.7');
    expect(ipInCidrs(ip, GUEST)).toBe(true);
  });

  it('a spoofed admin IP appended by a guest behind the proxy is still resolved to the guest', () => {
    // guest sends "X-Forwarded-For: 10.36.0.99" (spoof); Traefik appends the
    // guest's real IP → chain = "10.36.0.99, 10.36.110.7".
    const ip = getClientIp('10.42.0.1', '10.36.0.99, 10.36.110.7', TRUSTED);
    expect(ip).toBe('10.36.110.7');
    expect(ipInCidrs(ip, ADMIN)).toBe(false);
  });
});
