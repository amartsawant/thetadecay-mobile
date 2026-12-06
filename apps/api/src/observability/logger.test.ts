import { describe, expect, it } from 'vitest';
import { safeUrl } from './logger';

describe('safeUrl', () => {
  it('drops query strings, which carry email-link tokens', () => {
    expect(safeUrl('/v1/auth/verify-email?token=abc&callbackURL=/')).toBe(
      '/v1/auth/verify-email?[redacted]',
    );
  });
  it('masks the reset token in the path', () => {
    expect(safeUrl('/v1/auth/reset-password/abc123?callbackURL=/x')).toBe(
      '/v1/auth/reset-password/[redacted]?[redacted]',
    );
  });
  it('leaves ordinary paths alone', () => {
    expect(safeUrl('/v1/me')).toBe('/v1/me');
  });
});
