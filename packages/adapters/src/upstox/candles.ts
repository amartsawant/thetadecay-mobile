// 1-minute candles from Upstox: today's (intraday), past days' (historical) and expired
// contracts'. Each comes back as [time, open, high, low, close, volume, oi], newest first.
import { z } from 'zod';
import { SourceError, toPaise, type Candle, type Transport } from '../types';
import { enc, getJson } from './http';

const candleRow = z.tuple([
  z.union([z.string(), z.number()]),
  z.number(),
  z.number(),
  z.number(),
  z.number(),
  z.number(),
  z.number().optional(),
]);
const candleResponse = z.object({ data: z.object({ candles: z.array(z.unknown()) }) });

function startMs(raw: string | number): number | null {
  const ms = typeof raw === 'number' ? raw : Date.parse(raw);
  return Number.isFinite(ms) ? ms : null;
}

/** Parses candles oldest first. Rows that fail are counted, not guessed. */
export function parseCandles(body: unknown): { candles: Candle[]; skipped: number } {
  const parsed = candleResponse.safeParse(body);
  if (!parsed.success) throw new SourceError('candles: unexpected response shape', null);
  const candles: Candle[] = [];
  let skipped = 0;
  for (const raw of parsed.data.data.candles) {
    const row = candleRow.safeParse(raw);
    const at = row.success ? startMs(row.data[0]) : null;
    if (!row.success || at === null) {
      skipped += 1;
      continue;
    }
    const [, o, h, l, c, v, oi] = row.data;
    candles.push({
      startMs: at,
      openPaise: toPaise(o),
      highPaise: toPaise(h),
      lowPaise: toPaise(l),
      closePaise: toPaise(c),
      volume: v,
      oi: oi ?? null,
    });
  }
  candles.sort((a, b) => a.startMs - b.startMs);
  return { candles, skipped };
}

export async function intradayCandles(
  transport: Transport,
  token: string,
  vendorKey: string,
): Promise<{ candles: Candle[]; skipped: number }> {
  const path = `/v3/historical-candle/intraday/${enc(vendorKey)}/minutes/1`;
  return parseCandles(await getJson(transport, token, path, 'intraday candles'));
}

/** Past days' 1-minute candles, from..to inclusive (YYYY-MM-DD, at most a month). */
export async function historicalCandles(
  transport: Transport,
  token: string,
  vendorKey: string,
  from: string,
  to: string,
): Promise<{ candles: Candle[]; skipped: number }> {
  const path = `/v3/historical-candle/${enc(vendorKey)}/minutes/1/${to}/${from}`;
  return parseCandles(await getJson(transport, token, path, 'historical candles'));
}

/** `expiredKey` is the key the expired-contracts list gave, which already holds the expiry. */
export async function expiredCandles(
  transport: Transport,
  token: string,
  expiredKey: string,
  from: string,
  to: string,
): Promise<{ candles: Candle[]; skipped: number }> {
  const path = `/v2/expired-instruments/historical-candle/${enc(expiredKey)}/1minute/${to}/${from}`;
  return parseCandles(await getJson(transport, token, path, 'expired candles'));
}
