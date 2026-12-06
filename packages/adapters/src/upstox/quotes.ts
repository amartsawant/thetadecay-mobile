// Last traded prices from Upstox's LTP endpoint (V3), up to 500 instruments a request. Used to
// test a token and to price instruments when the live feed is not running.
import { z } from 'zod';
import { SourceError, toPaise, type Transport } from '../types';
import { enc, getJson } from './http';

const CHUNK = 500;
const ltpResponse = z.object({
  data: z.record(z.string(), z.object({ instrument_token: z.string(), last_price: z.number() })),
});

/** Last prices in paise, keyed by Upstox key. */
export async function lastPrices(
  transport: Transport,
  token: string,
  vendorKeys: readonly string[],
): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (let i = 0; i < vendorKeys.length; i += CHUNK) {
    const query = vendorKeys
      .slice(i, i + CHUNK)
      .map(enc)
      .join(',');
    const body = await getJson(
      transport,
      token,
      `/v3/market-quote/ltp?instrument_key=${query}`,
      'last prices',
    );
    const parsed = ltpResponse.safeParse(body);
    if (!parsed.success) throw new SourceError('last prices: unexpected response shape', null);
    for (const row of Object.values(parsed.data.data)) {
      out.set(row.instrument_token, toPaise(row.last_price));
    }
  }
  return out;
}
