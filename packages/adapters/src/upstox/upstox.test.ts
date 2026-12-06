import { describe, expect, it, vi } from 'vitest';
import type { OpenSocket, SocketEvents, Transport } from '../types';
import { parseCandles } from './candles';
import { emptyKeyMap, parseContracts } from './contracts';
import { decodeFeedResponse, encodeFeedResponse } from './feed-proto';
import { ticksFrom } from './live';
import { createUpstoxSource } from './upstox-source';

const TOKEN = 'secret-token-value';

const contract = (key: string, strike: number, type: 'CE' | 'PE', expiry = '2026-12-08') => ({
  instrument_key: key,
  expiry,
  strike_price: strike,
  instrument_type: type,
  lot_size: 75,
  tick_size: 5,
  weekly: true,
});

function fakeTransport(routes: Record<string, { status: number; body: unknown }>): Transport & {
  seen: { url: string; headers: Record<string, string> }[];
} {
  const seen: { url: string; headers: Record<string, string> }[] = [];
  return {
    seen,
    getJson: async (url, headers) => {
      seen.push({ url, headers });
      const hit = Object.entries(routes).find(([path]) => url.includes(path));
      return hit ? hit[1] : { status: 404, body: null };
    },
    getBytes: async () => ({ status: 404, body: null }),
  };
}

describe('contracts', () => {
  it('maps each contract to an app key and back, skipping bad rows', () => {
    const keys = emptyKeyMap();
    const body = { data: [contract('NSE_FO|1', 24500, 'CE'), { nonsense: true }] };
    const { contracts, skipped } = parseContracts(body, 'NIFTY', keys);
    expect(skipped).toBe(1);
    expect(contracts[0]).toMatchObject({
      key: 'NIFTY:2026-12-08:24500:CE',
      strikePaise: 2_450_000,
      lotSize: 75,
      tickSizePaise: 5,
    });
    expect(keys.toVendor.get('NIFTY:2026-12-08:24500:CE')).toBe('NSE_FO|1');
    expect(keys.toApp.get('NSE_FO|1')).toBe('NIFTY:2026-12-08:24500:CE');
  });
});

describe('candles', () => {
  it('parses newest-first rows into oldest-first paise candles with OI', () => {
    const body = {
      data: {
        candles: [
          ['2026-12-04T09:16:00+05:30', 101.5, 102, 101, 101.75, 1500, 120000],
          ['2026-12-04T09:15:00+05:30', 100, 101.6, 99.95, 101.5, 3000, 118000],
          ['bad'],
        ],
      },
    };
    const { candles, skipped } = parseCandles(body);
    expect(skipped).toBe(1);
    expect(candles.map((c) => c.startMs)).toEqual([
      Date.parse('2026-12-04T03:45:00Z'),
      Date.parse('2026-12-04T03:46:00Z'),
    ]);
    expect(candles[1]).toMatchObject({ closePaise: 10175, oi: 120000, volume: 1500 });
  });
});

describe('live feed', () => {
  it('turns LTPC messages into ticks for known instruments only', () => {
    const keys = emptyKeyMap();
    keys.toApp.set('NSE_FO|1', 'NIFTY:2026-12-08:24500:CE');
    const message = encodeFeedResponse({
      type: 'live_feed',
      feeds: {
        'NSE_FO|1': { ltpc: { ltp: 112.35, ltt: 1765000000000, cp: 100 } },
        'NSE_FO|999': { ltpc: { ltp: 5, ltt: 1765000000000 } },
      },
    });
    expect(ticksFrom(decodeFeedResponse(message), keys)).toEqual([
      { key: 'NIFTY:2026-12-08:24500:CE', ltpPaise: 11235, exchangeTs: 1765000000000 },
    ]);
  });

  it('subscribes in LTPC mode with a binary frame once the socket opens', async () => {
    const transport = fakeTransport({
      '/v3/feed/market-data-feed/authorize': {
        status: 200,
        body: { data: { authorized_redirect_uri: 'wss://feed.example/one-time-code' } },
      },
    });
    const sent: Uint8Array[] = [];
    let events: SocketEvents | undefined;
    const openSocket: OpenSocket = (_url, e) => {
      events = e;
      return { send: (d) => sent.push(d), close: () => undefined };
    };
    const source = createUpstoxSource({ token: TOKEN, transport, openSocket });
    const pending = source.connectLive(['NIFTY:SPOT'], {
      onTicks: () => undefined,
      onMarketStatus: () => undefined,
      onMessageBytes: () => undefined,
      onClose: () => undefined,
    });
    await vi.waitFor(() => expect(events).toBeDefined());
    events?.onOpen();
    await pending;
    const request = JSON.parse(new TextDecoder().decode(sent[0]));
    expect(request).toMatchObject({
      method: 'sub',
      data: { mode: 'ltpc', instrumentKeys: ['NSE_INDEX|Nifty 50'] },
    });
  });
});

describe('source', () => {
  it('sends the token only as a bearer header and keeps it out of errors', async () => {
    const transport = fakeTransport({ '/v3/market-quote/ltp': { status: 401, body: null } });
    const source = createUpstoxSource({ token: TOKEN, transport, openSocket: () => fail() });
    const error = await source.checkToken('NIFTY').catch((e: unknown) => e);
    expect(String(error)).toContain('HTTP 401');
    expect(String(error)).not.toContain(TOKEN);
    expect(transport.seen[0]?.url).not.toContain(TOKEN);
    expect(transport.seen[0]?.headers.authorization).toBe(`Bearer ${TOKEN}`);
  });

  it('returns the index price from the LTP endpoint', async () => {
    const transport = fakeTransport({
      '/v3/market-quote/ltp': {
        status: 200,
        body: {
          data: {
            'NSE_INDEX:Nifty 50': { instrument_token: 'NSE_INDEX|Nifty 50', last_price: 24512.4 },
          },
        },
      },
    });
    const source = createUpstoxSource({ token: TOKEN, transport, openSocket: () => fail() });
    expect(await source.checkToken('NIFTY')).toEqual({ spotPaise: 2_451_240 });
  });

  it('asks for candles by the contract it mapped, and refuses unknown keys', async () => {
    const transport = fakeTransport({
      '/v2/option/contract': { status: 200, body: { data: [contract('NSE_FO|7', 24500, 'PE')] } },
      '/v3/historical-candle/intraday/NSE_FO%7C7/minutes/1': {
        status: 200,
        body: { data: { candles: [] } },
      },
    });
    const source = createUpstoxSource({ token: TOKEN, transport, openSocket: () => fail() });
    await source.optionContracts('NIFTY');
    await expect(source.intradayCandles('NIFTY:2026-12-08:24500:PE')).resolves.toEqual({
      candles: [],
      skipped: 0,
    });
    await expect(source.intradayCandles('NIFTY:2026-12-08:99999:PE')).rejects.toThrow(
      /unknown instrument/,
    );
  });
});

function fail(): never {
  throw new Error('not expected');
}
