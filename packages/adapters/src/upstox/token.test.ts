import { describe, expect, it } from 'vitest';
import { tokenExpiresOn } from './token';

function jwt(claims: object): string {
  const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${enc({ alg: 'HS256', typ: 'JWT' })}.${enc(claims)}.signature`;
}

describe('tokenExpiresOn', () => {
  it('reads the expiry as an IST date', () => {
    // 2027-12-05 20:00 UTC is 6 Dec 01:30 IST.
    const exp = Date.UTC(2027, 11, 5, 20, 0, 0) / 1000;
    expect(tokenExpiresOn(jwt({ sub: 'x', exp }))).toBe('2027-12-06');
  });

  it('returns null for anything it cannot read', () => {
    expect(tokenExpiresOn('not-a-token')).toBeNull();
    expect(tokenExpiresOn(jwt({ sub: 'x' }))).toBeNull();
    expect(tokenExpiresOn(jwt({ exp: 'soon' }))).toBeNull();
    expect(tokenExpiresOn('a.%%%.c')).toBeNull();
  });
});
