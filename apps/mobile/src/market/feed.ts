// The app's one live price connection. Screens and running strategies say which instruments
// they want; the feed subscribes only to those, reconnects with a growing wait after a drop,
// and re-subscribes on the new connection. Prices carry the exchange's own timestamp, so
// staleness is judged by exchange time, never by when a message arrived.
import type { DataSource, LiveConnection, PriceTick } from '@optiq/adapters';

export type LiveQuote = { pricePaise: number; exchangeTs: number };

export type FeedStats = {
  connected: boolean;
  connectedAt: number | null;
  reconnects: number;
  bytes: number;
  ticks: number;
  lastClose: string | null;
  /** Spans when instruments were wanted but the connection was down (UTC ms). */
  outages: { from: number; to: number | null }[];
};

export type Timers = {
  now: () => number;
  later: (fn: () => void, ms: number) => () => void;
};

export const browserTimers: Timers = {
  now: () => Date.now(),
  later: (fn, ms) => {
    const id = setTimeout(fn, ms);
    return () => clearTimeout(id);
  },
};

/** Waits before each reconnect attempt; the last one repeats. */
export const RECONNECT_WAIT_MS = [1_000, 2_000, 5_000, 10_000, 30_000] as const;
/** A connection that stayed up this long resets the wait to the first step. */
const STEADY_MS = 60_000;

export type LiveFeed = ReturnType<typeof createLiveFeed>;

// eslint-disable-next-line @typescript-eslint/explicit-module-boundary-types
export function createLiveFeed(source: DataSource, timers: Timers = browserTimers) {
  const wants = new Map<string, Set<string>>();
  const quotes = new Map<string, LiveQuote>();
  const listeners = new Set<() => void>();
  const stats: FeedStats = {
    connected: false,
    connectedAt: null,
    reconnects: 0,
    bytes: 0,
    ticks: 0,
    lastClose: null,
    outages: [],
  };
  let conn: LiveConnection | null = null;
  let subscribed = new Set<string>();
  let attempt = 0;
  let cancelRetry: (() => void) | null = null;
  let connecting = false;
  let stopped = true;

  const notify = (): void => listeners.forEach((l) => l());

  function wanted(): Set<string> {
    const all = new Set<string>();
    for (const keys of wants.values()) keys.forEach((k) => all.add(k));
    return all;
  }

  function openOutage(): void {
    const last = stats.outages.at(-1);
    if (!last || last.to !== null) stats.outages.push({ from: timers.now(), to: null });
  }

  function closeOutage(): void {
    const last = stats.outages.at(-1);
    if (last && last.to === null) last.to = timers.now();
  }

  function onTicks(ticks: PriceTick[]): void {
    for (const t of ticks) {
      const prev = quotes.get(t.key);
      // An older exchange time never replaces a newer price.
      if (prev && prev.exchangeTs > t.exchangeTs) continue;
      quotes.set(t.key, { pricePaise: t.ltpPaise, exchangeTs: t.exchangeTs });
    }
    stats.ticks += ticks.length;
    notify();
  }

  function scheduleRetry(): void {
    if (stopped || cancelRetry) return;
    const wait = RECONNECT_WAIT_MS[Math.min(attempt, RECONNECT_WAIT_MS.length - 1)] ?? 30_000;
    attempt += 1;
    cancelRetry = timers.later(() => {
      cancelRetry = null;
      void connect();
    }, wait);
  }

  async function connect(): Promise<void> {
    const keys = wanted();
    if (stopped || conn || connecting || keys.size === 0) return;
    connecting = true;
    let opened: LiveConnection | null = null;
    try {
      opened = await source.connectLive([...keys], {
        onTicks,
        onMarketStatus: () => undefined,
        onMessageBytes: (n) => {
          stats.bytes += n;
        },
        onClose: (detail) => {
          if (conn !== opened) return;
          conn = null;
          const upFor = timers.now() - (stats.connectedAt ?? timers.now());
          if (upFor >= STEADY_MS) attempt = 0;
          stats.connected = false;
          stats.lastClose = detail;
          if (!stopped && wanted().size > 0) {
            openOutage();
            stats.reconnects += 1;
            scheduleRetry();
          }
          notify();
        },
      });
    } catch (e) {
      stats.lastClose = e instanceof Error ? e.message : 'could not connect';
      connecting = false;
      openOutage();
      scheduleRetry();
      notify();
      return;
    }
    connecting = false;
    if (stopped) {
      opened.close();
      return;
    }
    conn = opened;
    subscribed = keys;
    stats.connected = true;
    stats.connectedAt = timers.now();
    closeOutage();
    sync();
    notify();
  }

  /** Brings the open connection's subscriptions in line with what is wanted now. */
  function sync(): void {
    const keys = wanted();
    if (!conn) {
      if (keys.size > 0 && !cancelRetry) void connect();
      return;
    }
    if (keys.size === 0) {
      const c = conn;
      conn = null;
      stats.connected = false;
      subscribed = new Set();
      c.close();
      return;
    }
    const add = [...keys].filter((k) => !subscribed.has(k));
    const drop = [...subscribed].filter((k) => !keys.has(k));
    if (add.length) conn.subscribe(add);
    if (drop.length) conn.unsubscribe(drop);
    subscribed = keys;
  }

  return {
    start(): void {
      stopped = false;
      sync();
    },
    stop(): void {
      stopped = true;
      cancelRetry?.();
      cancelRetry = null;
      closeOutage();
      const c = conn;
      conn = null;
      stats.connected = false;
      c?.close();
      notify();
    },
    /** Sets the instruments one owner (a screen, a strategy) wants; replaces its old list. */
    want(owner: string, keys: readonly string[]): void {
      wants.set(owner, new Set(keys));
      if (!stopped) sync();
    },
    release(owner: string): void {
      wants.delete(owner);
      if (!stopped) sync();
    },
    quote: (key: string): LiveQuote | undefined => quotes.get(key),
    quotes: (): ReadonlyMap<string, LiveQuote> => quotes,
    stats: (): Readonly<FeedStats> => stats,
    subscribed: (): ReadonlySet<string> => subscribed,
    onChange(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
