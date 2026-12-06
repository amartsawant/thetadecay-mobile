// Optiq's own market-data types, shared by the adapters, the feed, the API and the web app.
// Vendor formats never get past an adapter: everything here is vendor-neutral.
// Prices are integer paise. Timestamps are epoch milliseconds (UTC); dates are IST calendar
// dates as YYYY-MM-DD, because expiries and trading days are Indian calendar days.
import { z } from 'zod';

export const exchangeSchema = z.enum(['NSE', 'BSE']);
export type Exchange = z.infer<typeof exchangeSchema>;

export const optionTypeSchema = z.enum(['CE', 'PE']);
export type OptionType = z.infer<typeof optionTypeSchema>;

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const paise = z.number().int().nonnegative();

/**
 * Optiq instrument keys: `NIFTY:SPOT` for an index, `NIFTY:2026-12-01:24100:CE` for an option
 * (index, expiry, strike in rupees, type). They never contain a vendor symbol.
 */
export const instrumentKeySchema = z
  .string()
  .regex(/^[A-Z0-9]+:(SPOT|\d{4}-\d{2}-\d{2}:\d+(\.\d{1,2})?:(CE|PE))$/);

export function spotKey(index: string): string {
  return `${index}:SPOT`;
}

export function optionKey(
  index: string,
  expiry: string,
  strikePaise: number,
  type: OptionType,
): string {
  const rupees =
    strikePaise % 100 === 0 ? String(strikePaise / 100) : (strikePaise / 100).toFixed(2);
  return `${index}:${expiry}:${rupees}:${type}`;
}

export const instrumentSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('index'),
    key: instrumentKeySchema,
    index: z.string(),
    exchange: exchangeSchema,
  }),
  z.object({
    kind: z.literal('option'),
    key: instrumentKeySchema,
    index: z.string(),
    exchange: exchangeSchema,
    optionType: optionTypeSchema,
    expiry: isoDate,
    strikePaise: paise.positive(),
    lotSize: z.number().int().positive(),
    tickSizePaise: z.number().int().positive(),
  }),
]);
export type Instrument = z.infer<typeof instrumentSchema>;
export type OptionInstrument = Extract<Instrument, { kind: 'option' }>;

export const greeksSchema = z.object({
  delta: z.number(),
  gamma: z.number(),
  theta: z.number(),
  vega: z.number(),
});
export type Greeks = z.infer<typeof greeksSchema>;

/** One price update for one instrument, as an adapter delivers it and the feed publishes it. */
export const tickSchema = z.object({
  key: instrumentKeySchema,
  ltpPaise: paise,
  /** Exchange time of the last trade: the only clock staleness is measured against. */
  exchangeTs: z.number().int().positive(),
  /** Previous session close, for the day's change. */
  closePaise: paise.nullable(),
  oi: z.number().nonnegative().nullable(),
  volume: z.number().int().nonnegative().nullable(),
  /** Implied volatility in percent, when the provider gives it. */
  iv: z.number().nonnegative().nullable(),
  greeks: greeksSchema.nullable(),
  /** The session's open, high and low so far, when the provider sends them (indexes). */
  day: z.object({ openPaise: paise, highPaise: paise, lowPaise: paise }).nullable().optional(),
});
export type Tick = z.infer<typeof tickSchema>;

/** Is the market open for an exchange on a given day, and when. */
export type MarketSession =
  | { open: true; opensAt: number; closesAt: number }
  | { open: false; reason: 'holiday' | 'weekend' | 'unknown' };

export const indexFeedStatusSchema = z.enum(['live', 'stale', 'closed', 'waiting']);
export type IndexFeedStatus = z.infer<typeof indexFeedStatusSchema>;

export const feedHealthSchema = z.object({
  /** The provider's display name, read from the adapter at run time. */
  provider: z.string(),
  connected: z.boolean(),
  freshnessLimitMs: z.number().int().positive(),
  indexes: z.array(
    z.object({
      index: z.string(),
      status: indexFeedStatusSchema,
      lastExchangeTs: z.number().int().nullable(),
      /**
       * When today's session shuts (the calendar's hours, or the standard hours when it is
       * unknown); null when the exchange does not trade today. Lets a reader tell a feed that
       * died after the close from a stale market. Missing in reports from older feeds.
       */
      closesAt: z.number().int().nullable().optional(),
    }),
  ),
  /** When the feed process last wrote this. If it is old, the feed process itself is down. */
  updatedAt: z.number().int(),
});
export type FeedHealth = z.infer<typeof feedHealthSchema>;
