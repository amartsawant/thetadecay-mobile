// Summaries of a candle list: how many minutes of a session are present, which are missing,
// and whether open interest came with them.
import type { Candle } from '@optiq/adapters';
import {
  istDate,
  istMinuteOfDay,
  istTime,
  SESSION_FIRST_MINUTE,
  SESSION_LAST_MINUTE,
} from './time';

export type CandleStats = {
  count: number;
  first: string | null;
  last: string | null;
  /** Session minutes (9:15 to `upTo`, IST) with no candle. */
  missing: number;
  missingSample: string[];
  withOi: number;
};

const hhmm = (minute: number): string =>
  `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;

/** Stats for one IST date. `upToMinute` limits the expected minutes (e.g. now, mid-session). */
export function candleStats(
  candles: readonly Candle[],
  date: string,
  upToMinute = SESSION_LAST_MINUTE,
): CandleStats {
  const day = candles.filter((c) => istDate(c.startMs) === date);
  const have = new Set(day.map((c) => istMinuteOfDay(c.startMs)));
  const missing: string[] = [];
  for (let m = SESSION_FIRST_MINUTE; m <= Math.min(upToMinute, SESSION_LAST_MINUTE); m += 1) {
    if (!have.has(m)) missing.push(hhmm(m));
  }
  const first = day[0];
  const last = day[day.length - 1];
  return {
    count: day.length,
    first: first ? istTime(first.startMs) : null,
    last: last ? istTime(last.startMs) : null,
    missing: missing.length,
    missingSample: missing.slice(0, 20),
    withOi: day.filter((c) => c.oi !== null && c.oi > 0).length,
  };
}

/** Candles grouped by IST date. */
export function byDate(candles: readonly Candle[]): Map<string, Candle[]> {
  const out = new Map<string, Candle[]>();
  for (const c of candles) {
    const d = istDate(c.startMs);
    const list = out.get(d) ?? [];
    list.push(c);
    out.set(d, list);
  }
  return out;
}
