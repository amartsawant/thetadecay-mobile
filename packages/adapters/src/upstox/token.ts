// When the user's data token stops working. The provider's token is a JWT whose `exp` claim
// is the expiry time; this reads that claim only (no signature check, no network) and turns it
// into the IST date the app shows and the server stores for reminders. Unknown shape: null,
// and the app asks the user for the date instead of guessing.
const IST_OFFSET_MS = 330 * 60 * 1000;

export function tokenExpiresOn(token: string): string | null {
  const parts = token.trim().split('.');
  if (parts.length !== 3 || !parts[1]) return null;
  let claims: unknown;
  try {
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    claims = JSON.parse(atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, '=')));
  } catch {
    return null;
  }
  if (!claims || typeof claims !== 'object' || !('exp' in claims)) return null;
  const exp = (claims as { exp: unknown }).exp;
  if (typeof exp !== 'number' || !Number.isFinite(exp) || exp <= 0) return null;
  return new Date(exp * 1000 + IST_OFFSET_MS).toISOString().slice(0, 10);
}
