// Authorised GETs to the Upstox API. Errors carry the HTTP status and a short label only:
// never the token, the full URL or the response body.
import { SourceError, type Transport } from '../types';

export const API = 'https://api.upstox.com';

export async function getJson(
  transport: Transport,
  token: string,
  path: string,
  what: string,
): Promise<unknown> {
  let result;
  try {
    result = await transport.getJson(`${API}${path}`, {
      accept: 'application/json',
      authorization: `Bearer ${token}`,
    });
  } catch {
    throw new SourceError(`${what}: network error`, null);
  }
  if (result.status < 200 || result.status >= 300) {
    throw new SourceError(`${what}: HTTP ${result.status}`, result.status);
  }
  return result.body;
}

/** Encodes an Upstox key such as `NSE_INDEX|Nifty 50` for a path or query. */
export const enc = (vendorKey: string): string => encodeURIComponent(vendorKey);
