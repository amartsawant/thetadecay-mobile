// Log fields that must never reach logs (hard rule: no secrets in logs or error messages).
// Used by every server process's logger so the list lives in one place.
export const logRedactPaths: readonly string[] = [
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
  '*.password',
  '*.token',
  '*.accessToken',
  '*.refreshToken',
  '*.otp',
  '*.secret',
  '*.apiKey',
];
