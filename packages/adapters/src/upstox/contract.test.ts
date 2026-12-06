import { describe, expect, it } from 'vitest';
import { checkSource } from '../contract';
import type { DataCache, OpenSocket, SocketEvents } from '../types';
import { contractCacheName } from './contract-cache';
import { FIXTURE_NOW, fixtureTransport } from './fixtures';
import { createUpstoxSource } from './upstox-source';

const noSocket: OpenSocket = () => {
  throw new Error('no socket in this test');
};

function memoryCache(): DataCache & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    read: async (n) => store.get(n) ?? null,
    write: async (n, v) => {
      store.set(n, v);
    },
    remove: async (n) => {
      store.delete(n);
    },
    names: async () => [...store.keys()],
  };
}

describe('adapter contract on saved responses', () => {
  it('passes every check', async () => {
    const source = createUpstoxSource({
      token: 't',
      transport: fixtureTransport(),
      openSocket: noSocket,
      now: () => FIXTURE_NOW,
    });
    const checks = await checkSource(source, { index: 'NIFTY', now: FIXTURE_NOW });
    expect(checks.filter((c) => !c.ok)).toEqual([]);
    expect(checks.map((c) => c.name)).toHaveLength(5);
  });

  it('fails the candle check when candles are out of shape, without guessing', async () => {
    const broken = {
      status: 'success',
      data: { candles: [['2026-12-07T09:15:30+05:30', 10, 9, 11, 10, 1, 0]] },
    };
    const source = createUpstoxSource({
      token: 't',
      transport: fixtureTransport({ '/v3/historical-candle/intraday/': broken }),
      openSocket: noSocket,
      now: () => FIXTURE_NOW,
    });
    const checks = await checkSource(source, { index: 'NIFTY', now: FIXTURE_NOW });
    const today = checks.find((c) => c.name.startsWith('Today'));
    expect(today?.ok).toBe(false);
  });
});

describe('daily contract cache', () => {
  it('fetches once a day, reuses the cache, and drops older days', async () => {
    const cache = memoryCache();
    cache.store.set(contractCacheName('NIFTY', '2026-12-04'), '[]');
    const transport = fixtureTransport();
    const make = () =>
      createUpstoxSource({
        token: 't',
        transport,
        openSocket: noSocket,
        cache,
        now: () => FIXTURE_NOW,
      });
    const first = await make().optionContracts('NIFTY');
    expect(first.fromCache).toBe(false);
    expect(cache.store.has(contractCacheName('NIFTY', '2026-12-04'))).toBe(false);
    const saved = cache.store.get(contractCacheName('NIFTY', '2026-12-07')) ?? '';
    expect(saved).not.toContain('trading_symbol');

    const second = make();
    const again = await second.optionContracts('NIFTY');
    expect(again.fromCache).toBe(true);
    expect(again.contracts).toEqual(first.contracts);
    expect(transport.calls.filter((u) => u.includes('/v2/option/contract'))).toHaveLength(1);
    // the cached list also restores the key mapping, so candles can be asked for
    await expect(second.intradayCandles(again.contracts[0]?.key ?? '')).resolves.toBeDefined();
  });
});

describe('live subscriptions', () => {
  it('adds and removes instruments on the open connection', async () => {
    const sent: unknown[] = [];
    let events: SocketEvents | undefined;
    const openSocket: OpenSocket = (_url, e) => {
      events = e;
      return {
        send: (d) => sent.push(JSON.parse(new TextDecoder().decode(d))),
        close: () => undefined,
      };
    };
    const transport = fixtureTransport({
      '/v3/feed/market-data-feed/authorize': {
        data: { authorized_redirect_uri: 'wss://feed.example/code' },
      },
    });
    const source = createUpstoxSource({
      token: 't',
      transport,
      openSocket,
      now: () => FIXTURE_NOW,
    });
    const { contracts } = await source.optionContracts('NIFTY');
    const pending = source.connectLive(['NIFTY:SPOT'], {
      onTicks: () => undefined,
      onMarketStatus: () => undefined,
      onMessageBytes: () => undefined,
      onClose: () => undefined,
    });
    await new Promise((r) => setTimeout(r, 0));
    events?.onOpen();
    const conn = await pending;
    conn.subscribe([contracts[0]?.key ?? '']);
    conn.unsubscribe(['NIFTY:SPOT']);
    expect(sent).toMatchObject([
      { method: 'sub', data: { instrumentKeys: ['NSE_INDEX|Nifty 50'] } },
      { method: 'sub', data: { instrumentKeys: ['NSE_FO|1000'] } },
      { method: 'unsub', data: { instrumentKeys: ['NSE_INDEX|Nifty 50'] } },
    ]);
  });
});
