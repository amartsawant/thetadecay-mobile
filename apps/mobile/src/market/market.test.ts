import { checkSource, type DataSource, type LiveEvents } from '@optiq/adapters';
import { describe, expect, it } from 'vitest';
import { buildChain, chainKeys, upcomingExpiries } from './chain';
import { createDemoSource } from './demo-source';
import { createLiveFeed, RECONNECT_WAIT_MS, type Timers } from './feed';
import { createMinuteCandles, lastClosedMinute } from './minute-candles';
import { feedStatus } from './status';

const MON_11AM = Date.parse('2026-12-07T11:00:00+05:30');

function fakeTimers(start: number): Timers & { advance: (ms: number) => Promise<void>; t: number } {
  const jobs: { at: number; fn: () => void; id: number }[] = [];
  let id = 0;
  const self = {
    t: start,
    now: () => self.t,
    later: (fn: () => void, ms: number) => {
      const job = { at: self.t + ms, fn, id: (id += 1) };
      jobs.push(job);
      return () => {
        const i = jobs.indexOf(job);
        if (i >= 0) jobs.splice(i, 1);
      };
    },
    advance: async (ms: number) => {
      const end = self.t + ms;
      for (;;) {
        jobs.sort((a, b) => a.at - b.at);
        const next = jobs[0];
        if (!next || next.at > end) break;
        jobs.shift();
        self.t = next.at;
        next.fn();
        await new Promise((r) => setTimeout(r, 0));
      }
      self.t = end;
    },
  };
  return self;
}

function fakeLiveSource() {
  const conns: { keys: Set<string>; events: LiveEvents; closed: boolean }[] = [];
  let fail = 0;
  const source = {
    connectLive: async (keys: readonly string[], events: LiveEvents) => {
      if (fail > 0) {
        fail -= 1;
        throw new Error('live feed did not open');
      }
      const c = { keys: new Set(keys), events, closed: false };
      conns.push(c);
      return {
        subscribe: (k: readonly string[]) => k.forEach((x) => c.keys.add(x)),
        unsubscribe: (k: readonly string[]) => k.forEach((x) => c.keys.delete(x)),
        close: () => {
          c.closed = true;
        },
      };
    },
  } as unknown as DataSource;
  return { source, conns, failNext: (n: number) => (fail = n) };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('live feed', () => {
  it('subscribes only to what is wanted and follows changes', async () => {
    const { source, conns } = fakeLiveSource();
    const feed = createLiveFeed(source, fakeTimers(MON_11AM));
    feed.start();
    expect(conns).toHaveLength(0); // nothing wanted, no connection, no data used
    feed.want('screen', ['NIFTY:SPOT', 'A']);
    await flush();
    expect([...(conns[0]?.keys ?? [])]).toEqual(['NIFTY:SPOT', 'A']);
    feed.want('screen', ['NIFTY:SPOT', 'B']);
    expect([...(conns[0]?.keys ?? [])].sort()).toEqual(['B', 'NIFTY:SPOT']);
    feed.release('screen');
    expect(conns[0]?.closed).toBe(true);
  });

  it('keeps the newest price by exchange time', async () => {
    const { source, conns } = fakeLiveSource();
    const feed = createLiveFeed(source, fakeTimers(MON_11AM));
    feed.start();
    feed.want('s', ['A']);
    await flush();
    conns[0]?.events.onTicks([{ key: 'A', ltpPaise: 200, exchangeTs: 2 }]);
    conns[0]?.events.onTicks([{ key: 'A', ltpPaise: 100, exchangeTs: 1 }]);
    expect(feed.quote('A')).toEqual({ pricePaise: 200, exchangeTs: 2 });
  });

  it('reconnects with a growing wait, re-subscribes, and records the outage', async () => {
    const { source, conns, failNext } = fakeLiveSource();
    const timers = fakeTimers(MON_11AM);
    const feed = createLiveFeed(source, timers);
    feed.start();
    feed.want('s', ['A', 'B']);
    await flush();
    failNext(1);
    conns[0]?.events.onClose('closed (code 1006)');
    await timers.advance(RECONNECT_WAIT_MS[0]); // first retry fails
    expect(conns).toHaveLength(1);
    await timers.advance(RECONNECT_WAIT_MS[1]); // second succeeds
    expect(conns).toHaveLength(2);
    expect([...(conns[1]?.keys ?? [])]).toEqual(['A', 'B']);
    const s = feed.stats();
    expect(s.connected).toBe(true);
    expect(s.reconnects).toBe(1);
    expect(s.outages).toEqual([{ from: MON_11AM, to: MON_11AM + 3_000 }]);
  });

  it('stays quiet after stop', async () => {
    const { source, conns } = fakeLiveSource();
    const timers = fakeTimers(MON_11AM);
    const feed = createLiveFeed(source, timers);
    feed.start();
    feed.want('s', ['A']);
    await flush();
    feed.stop();
    conns[0]?.events.onClose('closed');
    await timers.advance(60_000);
    expect(conns).toHaveLength(1);
  });
});

describe('completed minute candles', () => {
  it('hands on each completed candle once, in order, and reports a missing minute', async () => {
    const timers = fakeTimers(MON_11AM + 30_000);
    const minute = (m: number) => MON_11AM - m * 60_000;
    let published = [minute(3), minute(2), minute(1)];
    const source = {
      intradayCandles: async () => ({
        skipped: 0,
        candles: published.map((startMs) => ({
          startMs,
          openPaise: 1,
          highPaise: 1,
          lowPaise: 1,
          closePaise: 1,
          volume: 1,
          oi: null,
        })),
      }),
    } as unknown as DataSource;
    const got: number[] = [];
    const missing: number[] = [];
    const candles = createMinuteCandles(
      source,
      { onCandle: (_k, c) => got.push(c.startMs), onMissing: (_k, m) => missing.push(m) },
      timers,
    );
    candles.track('NIFTY:SPOT', minute(3));
    await candles.roundNow();
    expect(got).toEqual([minute(2), minute(1)]);
    await candles.roundNow();
    expect(got).toHaveLength(2); // nothing twice
    // 11:00 closes; the provider skips 11:00 and publishes 11:01 later
    published = [minute(1), MON_11AM + 60_000];
    timers.t = MON_11AM + 2 * 60_000 + 5_000;
    await candles.roundNow();
    expect(got.at(-1)).toBe(MON_11AM + 60_000);
    expect(missing).toContain(MON_11AM);
  });

  it('knows which minute last closed', () => {
    expect(lastClosedMinute(MON_11AM + 59_999)).toBe(MON_11AM - 60_000);
    expect(lastClosedMinute(MON_11AM + 60_000)).toBe(MON_11AM);
  });
});

describe('option chain and staleness', () => {
  it('builds strikes around the money with delta only for fresh prices', async () => {
    const demo = createDemoSource(() => MON_11AM);
    const { contracts } = await demo.optionContracts('NIFTY');
    const expiry = upcomingExpiries(contracts, '2026-12-07')[0] ?? '';
    const spotPaise = (await demo.checkToken('NIFTY')).spotPaise;
    const keys = chainKeys(contracts, expiry, spotPaise, 2);
    expect(keys).toHaveLength(10);
    const prices = await demo.lastPrices(keys);
    const quotes = new Map(
      [...prices].map(([k, p], i) => [k, { pricePaise: p, exchangeTs: i === 0 ? 0 : MON_11AM }]),
    );
    const chain = buildChain({ contracts, expiry, spotPaise, quotes, now: MON_11AM, width: 2 });
    expect(chain.rows).toHaveLength(5);
    expect(chain.rows.filter((r) => r.atm)).toHaveLength(1);
    const sides = chain.rows.flatMap((r) => [r.ce, r.pe]);
    const late = sides.filter((s) => s && !s.fresh);
    expect(late).toHaveLength(1);
    expect(late[0]?.greeks).toBeNull();
    const call = chain.rows.find((r) => r.atm)?.ce;
    expect(call?.greeks?.delta).toBeGreaterThan(0.3);
    expect(call?.greeks?.delta).toBeLessThan(0.7);
  });

  it('marks the index stale when its price is old, closed outside hours', () => {
    const connected = { connected: true, connectedAt: MON_11AM - 60_000 };
    expect(feedStatus({ pricePaise: 1, exchangeTs: MON_11AM - 1_000 }, connected, MON_11AM)).toBe(
      'live',
    );
    expect(feedStatus({ pricePaise: 1, exchangeTs: MON_11AM - 60_000 }, connected, MON_11AM)).toBe(
      'stale',
    );
    const sunday = Date.parse('2026-12-06T11:00:00+05:30');
    expect(feedStatus(undefined, connected, sunday)).toBe('closed');
  });
});

describe('demo data', () => {
  it('meets the same adapter contract as the real provider', async () => {
    const demo = createDemoSource(() => MON_11AM);
    const checks = await checkSource(demo, { index: 'NIFTY', now: MON_11AM });
    expect(checks.filter((c) => !c.ok)).toEqual([]);
  });
});
