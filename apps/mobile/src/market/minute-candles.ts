// Completed 1-minute candles for the engine, from the provider's own candles (amar, 6 Dec 2026):
// the same candles catch-up replays, so live and catch-up decide on identical data. A short
// while after each minute closes, today's candles are fetched for every tracked instrument and
// each newly completed one is handed on, in order, exactly once. A minute the provider has not
// published yet is retried on the next round and reported as missing; it is never made up.
import type { Candle, DataSource } from '@optiq/adapters';
import { istDate, standardSession } from '@optiq/shared';
import type { Timers } from './feed';
import { browserTimers } from './feed';

const MINUTE = 60_000;
/**
 * How long after a minute closes to ask for its candle. A starting value: the Phase 0 and
 * Phase 3 device sessions measure how soon the provider publishes, and this is tuned from them.
 */
export const CANDLE_SETTLE_MS = 5_000;

export type CandleEvents = {
  onCandle: (key: string, candle: Candle) => void;
  /** A session minute whose candle had still not arrived on a later round. */
  onMissing?: (key: string, minuteStartMs: number) => void;
  onError?: (key: string, message: string) => void;
};

export type CandleStats = {
  rounds: number;
  requests: number;
  candles: number;
  missing: number;
  errors: number;
  /** ms from a minute's close to when its candle was handed on, for the latest candle. */
  lastDelayMs: number | null;
};

/** The start of the last minute that has fully closed at `now`. */
export const lastClosedMinute = (now: number): number => Math.floor(now / MINUTE) * MINUTE - MINUTE;

/** Session minute starts in (afterMs, uptoMs], for today's standard session. */
export function sessionMinutes(afterMs: number, uptoMs: number): number[] {
  const s = standardSession(istDate(uptoMs));
  if (!s.open) return [];
  const out: number[] = [];
  const first = Math.max(s.opensAt, afterMs + MINUTE);
  for (let t = first; t <= uptoMs && t < s.closesAt; t += MINUTE) out.push(t);
  return out;
}

export type MinuteCandles = ReturnType<typeof createMinuteCandles>;

// eslint-disable-next-line @typescript-eslint/explicit-module-boundary-types
export function createMinuteCandles(
  source: DataSource,
  events: CandleEvents,
  timers: Timers = browserTimers,
  settleMs: number = CANDLE_SETTLE_MS,
) {
  const tracked = new Map<string, { last: number; reported: Set<number> }>();
  const stats: CandleStats = {
    rounds: 0,
    requests: 0,
    candles: 0,
    missing: 0,
    errors: 0,
    lastDelayMs: null,
  };
  let cancel: (() => void) | null = null;
  let running = false;

  async function fetchFor(key: string, now: number): Promise<void> {
    const entry = tracked.get(key);
    if (!entry) return;
    stats.requests += 1;
    let candles: Candle[];
    try {
      candles = (await source.intradayCandles(key)).candles;
    } catch (e) {
      stats.errors += 1;
      events.onError?.(key, e instanceof Error ? e.message : 'candles failed');
      return;
    }
    const closedBy = lastClosedMinute(now);
    const fresh = candles.filter((c) => c.startMs > entry.last && c.startMs <= closedBy);
    for (const c of fresh) {
      entry.last = c.startMs;
      stats.candles += 1;
      stats.lastDelayMs = now - (c.startMs + MINUTE);
      events.onCandle(key, c);
    }
    // Minutes before the newest received one that never came: report each once.
    const have = new Set(candles.map((c) => c.startMs));
    const expected = sessionMinutes(closedBy - 30 * MINUTE, closedBy - MINUTE);
    for (const m of expected) {
      if (!have.has(m) && !entry.reported.has(m) && m <= entry.last) {
        entry.reported.add(m);
        stats.missing += 1;
        events.onMissing?.(key, m);
      }
    }
  }

  async function round(): Promise<void> {
    const now = timers.now();
    stats.rounds += 1;
    await Promise.all([...tracked.keys()].map((k) => fetchFor(k, now)));
  }

  function schedule(): void {
    if (!running) return;
    const now = timers.now();
    const next = Math.floor(now / MINUTE) * MINUTE + MINUTE + settleMs;
    cancel = timers.later(() => {
      void round().finally(schedule);
    }, next - now);
  }

  return {
    /** Follows an instrument from now on; candles before `sinceMs` are not handed on. */
    track(key: string, sinceMs: number = lastClosedMinute(timers.now())): void {
      if (!tracked.has(key)) tracked.set(key, { last: sinceMs, reported: new Set() });
    },
    untrack(key: string): void {
      tracked.delete(key);
    },
    start(): void {
      if (running) return;
      running = true;
      schedule();
    },
    stop(): void {
      running = false;
      cancel?.();
      cancel = null;
    },
    /** One round now (the Data check's "fetch now" and tests). */
    roundNow: round,
    stats: (): Readonly<CandleStats> => stats,
  };
}
