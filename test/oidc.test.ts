import { describe, expect, it } from 'vitest';
import { extractIsAdmin } from '../server/auth/oidc';

describe('extractIsAdmin', () => {
  const group = 'jukebox-admins';

  it('matches a Keycloak group with a leading slash', () => {
    expect(extractIsAdmin({ groups: ['/jukebox-admins'] }, group)).toBe(true);
  });
  it('matches a plain group name', () => {
    expect(extractIsAdmin({ groups: ['jukebox-admins'] }, group)).toBe(true);
  });
  it('matches a realm role', () => {
    expect(extractIsAdmin({ realm_access: { roles: ['jukebox-admins'] } }, group)).toBe(true);
  });
  it('matches a client (resource) role', () => {
    expect(
      extractIsAdmin({ resource_access: { 'baney-family-jukebox': { roles: ['jukebox-admins'] } } }, group),
    ).toBe(true);
  });
  it('denies when the group/role is absent', () => {
    expect(extractIsAdmin({ groups: ['/family'], realm_access: { roles: ['user'] } }, group)).toBe(false);
    expect(extractIsAdmin({}, group)).toBe(false);
  });
  it('is case-insensitive', () => {
    expect(extractIsAdmin({ groups: ['/Jukebox-Admins'] }, group)).toBe(true);
  });
});
