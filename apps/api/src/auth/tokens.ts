// The phone's two sign-in credentials (design doc, security: "short-lived access token plus a
// refresh token in secure storage"):
//
// - Access token: sent on every API call, works for 15 minutes. It names the user and the
//   sign-in (session) and is signed with a key derived from AUTH_SECRET. The API also checks
//   that the session still exists, so signing out or deleting the account stops it at once.
// - Refresh token: 32 random bytes, sent only to POST /v1/auth/refresh. The database keeps its
//   SHA-256, never the token, so a copy of the database cannot sign anyone in.
import { createHash, createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

export const ACCESS_TTL_SECONDS = 15 * 60;

export type AccessClaims = { sub: string; sid: string; exp: number };

const claimsSchema = z.strictObject({
  sub: z.string().min(1),
  sid: z.string().min(1),
  exp: z.number().int(),
});

export type TokenSigner = {
  sign: (claims: Omit<AccessClaims, 'exp'>, nowMs: number) => { token: string; exp: number };
  verify: (token: string, nowMs: number) => AccessClaims | null;
};

const PREFIX = 'oa1';

export function createTokenSigner(secret: string): TokenSigner {
  // A separate key for access tokens, so this signature can never be confused with the
  // auth library's own use of the secret.
  const key = Buffer.from(hkdfSync('sha256', secret, 'optiq-mobile', 'access-token-v1', 32));
  const mac = (payload: string) => createHmac('sha256', key).update(payload).digest();

  return {
    sign: (claims, nowMs) => {
      const exp = Math.floor(nowMs / 1000) + ACCESS_TTL_SECONDS;
      const payload = Buffer.from(JSON.stringify({ ...claims, exp })).toString('base64url');
      return { token: `${PREFIX}.${payload}.${mac(payload).toString('base64url')}`, exp };
    },
    verify: (token, nowMs) => {
      const parts = token.split('.');
      if (parts.length !== 3 || parts[0] !== PREFIX) return null;
      const [, payload = '', sig = ''] = parts;
      const given = Buffer.from(sig, 'base64url');
      const expected = mac(payload);
      if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
      let parsed: unknown;
      try {
        parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
      } catch {
        return null;
      }
      const claims = claimsSchema.safeParse(parsed);
      if (!claims.success || claims.data.exp <= Math.floor(nowMs / 1000)) return null;
      return claims.data;
    },
  };
}

export function newRefreshToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashRefreshToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
