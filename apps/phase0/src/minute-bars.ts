// Builds 1-minute bars on the phone from live ticks, by exchange time. These are compared with
// the provider's official 1-minute candles to see whether live and catch-up would agree.
import type { PriceTick } from '@optiq/adapters';
import { minuteStart } from './time';

export type MinuteBar = { o: number; h: number; l: number; c: number; ticks: number };

/** key -> minute start (ms) -> bar */
export type BarBook = Map<string, Map<number, MinuteBar>>;

export function addTicks(book: BarBook, ticks: readonly PriceTick[]): void {
  for (const t of ticks) {
    let bars = book.get(t.key);
    if (!bars) {
      bars = new Map();
      book.set(t.key, bars);
    }
    const m = minuteStart(t.exchangeTs);
    const bar = bars.get(m);
    if (!bar) bars.set(m, { o: t.ltpPaise, h: t.ltpPaise, l: t.ltpPaise, c: t.ltpPaise, ticks: 1 });
    else {
      bar.h = Math.max(bar.h, t.ltpPaise);
      bar.l = Math.min(bar.l, t.ltpPaise);
      bar.c = t.ltpPaise;
      bar.ticks += 1;
    }
  }
}

/** A plain object for saving: key -> [[minuteStart, o, h, l, c, ticks], ...] oldest first. */
export function serialiseBook(book: BarBook): Record<string, number[][]> {
  const out: Record<string, number[][]> = {};
  for (const [key, bars] of book) {
    out[key] = [...bars.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([m, b]) => [m, b.o, b.h, b.l, b.c, b.ticks]);
  }
  return out;
}
