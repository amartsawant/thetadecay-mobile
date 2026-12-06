// Saved responses in the provider's documented shapes, for the contract tests in CI. Built in
// code so the numbers are easy to read; replace with responses recorded on a phone when the
// Data check screen has captured a real session.
import type { Transport } from '../types';

const IST = '+05:30';
export const FIXTURE_NOW = Date.parse(`2026-12-07T11:00:00${IST}`);

const contractRows = [24400, 24450, 24500, 24550, 24600].flatMap((strike, i) =>
  (['CE', 'PE'] as const).map((type, j) => ({
    instrument_key: `NSE_FO|${1000 + i * 2 + j}`,
    expiry: '2026-12-08',
    strike_price: strike,
    instrument_type: type,
    lot_size: 75,
    tick_size: 5,
    weekly: true,
    trading_symbol: `NIFTY ${strike} ${type}`,
    exchange: 'NSE_FO',
  })),
);

function minuteCandles(day: string, count: number, base: number): unknown[] {
  const start = Date.parse(`${day}T09:15:00${IST}`);
  const rows = Array.from({ length: count }, (_, i) => {
    const t = new Date(start + i * 60_000 + 330 * 60_000).toISOString().slice(0, 19) + IST;
    const o = base + i;
    return [t, o, o + 3, o - 2, o + 1, 1000 + i, 0];
  });
  return rows.reverse(); // newest first, as the provider sends them
}

export const FIXTURES: Record<string, unknown> = {
  '/v2/option/contract': { status: 'success', data: contractRows },
  '/v3/market-quote/ltp': {
    status: 'success',
    data: Object.fromEntries([
      ['NSE_INDEX:Nifty 50', { instrument_token: 'NSE_INDEX|Nifty 50', last_price: 24512.4 }],
      ...contractRows.map((r, i) => [
        `NSE_FO:${r.instrument_key}`,
        { instrument_token: r.instrument_key, last_price: 80 + i },
      ]),
    ]),
  },
  '/v3/historical-candle/intraday/': {
    status: 'success',
    data: { candles: minuteCandles('2026-12-07', 105, 24480) },
  },
  '/v3/historical-candle/': {
    status: 'success',
    data: { candles: minuteCandles('2026-12-04', 375, 24300) },
  },
};

/** A transport that answers from FIXTURES (longest matching path first) and records calls. */
export function fixtureTransport(
  overrides: Record<string, unknown> = {},
): Transport & { calls: string[] } {
  const routes = { ...FIXTURES, ...overrides };
  const paths = Object.keys(routes).sort((a, b) => b.length - a.length);
  const calls: string[] = [];
  return {
    calls,
    getJson: async (url) => {
      calls.push(url);
      const hit = paths.find((p) => url.includes(p));
      return hit ? { status: 200, body: routes[hit] } : { status: 404, body: null };
    },
    getBytes: async () => ({ status: 404, body: null }),
  };
}
