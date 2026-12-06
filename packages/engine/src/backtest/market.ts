// One backtest day as the engine's MarketView: a single check at the session close, every
// price stamped with that time. A contract that did not trade is priced at its settlement
// price and remembered as estimated.
import { istInstant, spotKey } from '@optiq/shared';
import type { ExpiryListing, MarketView, Quote } from '../types';
import type { BacktestDay } from './types';

/** End-of-day backtests check rules once a day, at the close (Phase 5 decision 1). */
export const BACKTEST_CHECK_TIME = '15:30';

export type DayMarket = {
  date: string;
  market: MarketView;
  estimated: ReadonlySet<string>;
  ticks: Map<string, number>;
};

export function dayMarket(day: BacktestDay, index: string): DayMarket {
  const now = istInstant(day.date, BACKTEST_CHECK_TIME);
  const quotes: Record<string, Quote> = {};
  const estimated = new Set<string>();
  const ticks = new Map<string, number>();
  const byExpiry = new Map<string, { lotSize: number; strikes: Set<number> }>();
  quotes[spotKey(index)] = { pricePaise: day.spotClosePaise, exchangeTs: now };
  for (const c of day.contracts) {
    quotes[c.key] = { pricePaise: c.closePaise ?? c.settlePaise, exchangeTs: now };
    if (c.closePaise === null) estimated.add(c.key);
    ticks.set(c.key, c.tickSizePaise);
    const e = byExpiry.get(c.expiry) ?? { lotSize: c.lotSize, strikes: new Set<number>() };
    e.strikes.add(c.strikePaise);
    byExpiry.set(c.expiry, e);
  }
  const expiries: ExpiryListing[] = [...byExpiry.entries()]
    .filter(([date]) => date >= day.date)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([date, e]) => ({
      date,
      lotSize: e.lotSize,
      strikesPaise: [...e.strikes].sort((a, b) => a - b),
    }));
  return {
    date: day.date,
    market: {
      now,
      sessionOpen: true,
      freshnessLimitMs: 60_000,
      spotKey: spotKey(index),
      expiries,
      quotes,
    },
    estimated,
    ticks,
  };
}
