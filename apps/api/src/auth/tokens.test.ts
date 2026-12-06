import { describe, expect, it } from 'vitest';
import { ACCESS_TTL_SECONDS, createTokenSigner, hashRefreshToken, newRefreshToken } from './tokens';

const now = Date.UTC(2026, 11, 7, 4, 0, 0);
const signer = createTokenSigner('test-secret-0123456789abcdef0123456789abcdef');

describe('access tokens', () => {
  it('round-trips the user and session until they expire', () => {
    const { token } = signer.sign({ sub: 'u1', sid: 's1' }, now);
    expect(signer.verify(token, now)).toMatchObject({ sub: 'u1', sid: 's1' });
    expect(signer.verify(token, now + (ACCESS_TTL_SECONDS - 1) * 1000)).not.toBeNull();
    expect(signer.verify(token, now + ACCESS_TTL_SECONDS * 1000)).toBeNull();
  });

  it('refuses a token signed with another secret or with an edited payload', () => {
    const other = createTokenSigner('another-secret-0123456789abcdef0123456789');
    const { token } = other.sign({ sub: 'u1', sid: 's1' }, now);
    expect(signer.verify(token, now)).toBeNull();
    const [prefix, , sig] = signer.sign({ sub: 'u1', sid: 's1' }, now).token.split('.');
    const forged = Buffer.from(JSON.stringify({ sub: 'u2', sid: 's1', exp: 9e9 })).toString(
      'base64url',
    );
    expect(signer.verify(`${prefix}.${forged}.${sig}`, now)).toBeNull();
    expect(signer.verify('not-a-token', now)).toBeNull();
  });

  it('refresh tokens are random and stored as a hash', () => {
    const a = newRefreshToken();
    expect(a).not.toBe(newRefreshToken());
    expect(a.length).toBeGreaterThanOrEqual(43);
    expect(hashRefreshToken(a)).toMatch(/^[0-9a-f]{64}$/);
  });
});
