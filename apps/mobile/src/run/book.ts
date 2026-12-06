// What the runner knows of the market: each instrument's latest completed 1-minute candle, its
// close standing as the price at the end of that minute, plus each index's listed expiries and
// strikes from the day's contract list. Decisions are made "as of" a minute's close, so live
// running and catch-up replay see exactly the same view.
import type { Candle, OptionContract } from '@optiq/adapters';
import { MARKET_DATA } from '@optiq/config';
import type { ExpiryListing, MarketView, Quote } from '@optiq/engine';
import { istDate, spotKey, withinStandardHours } from '@optiq/shared';

const MINUTE = 60_000;

/** The price a candle stands for: its close, timed at the last moment of its minute. */
export const candleQuote = (c: Candle): Quote => ({
  pricePaise: c.closePaise,
  exchangeTs: c.startMs + MINUTE - 1,
});

export type InstrumentInfo = { lotSize: number; tickSizePaise: number };

export type MarketBook = ReturnType<typeof createMarketBook>;

// eslint-disable-next-line @typescript-eslint/explicit-module-boundary-types
export function createMarketBook() {
  const quotes: Record<string, Quote> = {};
  const expiries = new Map<string, ExpiryListing[]>();
  const info = new Map<string, InstrumentInfo>();
  let listedOn = '';

  return {
    /** A completed candle. An older one never replaces a newer price. */
    candle(key: string, c: Candle): void {
      const q = candleQuote(c);
      const prev = quotes[key];
      if (prev && prev.exchangeTs >= q.exchangeTs) return;
      quotes[key] = q;
    },
    quote: (key: string): Quote | undefined => quotes[key],
    instrument: (key: string): InstrumentInfo | undefined => info.get(key),
    listed: (key: string): boolean => info.has(key),
    listedOn: (): string => listedOn,
    /** Today's contract list for an index (upcoming expiries only). */
    setContracts(index: string, contracts: readonly OptionContract[], now: number): void {
      const today = istDate(now);
      const byExpiry = new Map<string, { lot: number; strikes: Set<number> }>();
      for (const c of contracts) {
        if (c.expiry < today) continue;
        info.set(c.key, { lotSize: c.lotSize, tickSizePaise: c.tickSizePaise });
        const e = byExpiry.get(c.expiry) ?? { lot: c.lotSize, strikes: new Set<number>() };
        e.strikes.add(c.strikePaise);
        byExpiry.set(c.expiry, e);
      }
      expiries.set(
        index,
        [...byExpiry.entries()]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([date, e]) => ({
            date,
            lotSize: e.lot,
            strikesPaise: [...e.strikes].sort((a, b) => a - b),
          })),
      );
      listedOn = today;
    },
    /**
     * The engine's view at `now` (a minute close). The session follows the standard hours: a
     * weekday holiday counts as open, so its silent prices show as stale and nothing acts.
     */
    view(index: string, now: number): MarketView {
      return {
        now,
        sessionOpen: withinStandardHours(now - 1),
        freshnessLimitMs: MARKET_DATA.freshnessLimitMs,
        legFreshnessLimitMs: MARKET_DATA.legFreshnessLimitMs,
        spotKey: spotKey(index),
        expiries: expiries.get(index) ?? [],
        quotes,
      };
    },
  };
}
