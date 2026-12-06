// Request and response shapes for market data: the option chain, feed health and the live
// stream. Shared by the API (validates) and the web app (types and parsing).
import { z } from 'zod';
import { dayRangeSchema } from '../day-range';
import { feedHealthSchema, greeksSchema, instrumentKeySchema } from '../market';

export const marketIndexSchema = z.object({
  code: z.string(),
  name: z.string(),
  exchange: z.string(),
  /** Upcoming expiries read from the instrument master, nearest first. */
  expiries: z.array(z.string()),
  lotSize: z.number().int().nullable(),
});

export const marketIndexesResponseSchema = z.object({
  indexes: z.array(marketIndexSchema),
  instrumentsRefreshedAt: z.string().nullable(),
});
export type MarketIndexesResponse = z.infer<typeof marketIndexesResponseSchema>;

export const chainQuerySchema = z.object({
  index: z.string().regex(/^[A-Z0-9]{2,20}$/),
  expiry: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
});
export type ChainQuery = z.infer<typeof chainQuerySchema>;

/** The latest known values for one instrument. Null fields are not known yet. */
export const quoteSchema = z.object({
  key: instrumentKeySchema,
  ltpPaise: z.number().int().nullable(),
  closePaise: z.number().int().nullable(),
  exchangeTs: z.number().int().nullable(),
  oi: z.number().nullable(),
  volume: z.number().int().nullable(),
  iv: z.number().nullable(),
  greeks: greeksSchema.nullable(),
});
export type Quote = z.infer<typeof quoteSchema>;

export const chainRowSchema = z.object({
  strikePaise: z.number().int(),
  call: quoteSchema.nullable(),
  put: quoteSchema.nullable(),
});
export type ChainRow = z.infer<typeof chainRowSchema>;

export const chainResponseSchema = z.object({
  index: z.string(),
  name: z.string(),
  expiry: z.string().nullable(),
  expiries: z.array(z.string()),
  lotSize: z.number().int().nullable(),
  spot: quoteSchema.nullable(),
  /** The listed strike closest to spot; null until spot is known. */
  atmStrikePaise: z.number().int().nullable(),
  rows: z.array(chainRowSchema),
  health: feedHealthSchema.nullable(),
});
export type ChainResponse = z.infer<typeof chainResponseSchema>;

export const feedHealthResponseSchema = z.object({ health: feedHealthSchema.nullable() });

/** One server-sent event on /v1/market/stream. */
export const streamMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('quotes'), quotes: z.array(quoteSchema) }),
  z.object({ type: z.literal('health'), health: feedHealthSchema }),
]);
export type StreamMessage = z.infer<typeof streamMessageSchema>;

/**
 * One index on the Home screen: its spot quote (last price, previous close), today's range,
 * the nearest expiry, and the move the option prices imply by then (one standard deviation,
 * an estimate). Fields are null when the feed has not sent them yet.
 */
export const indexOverviewSchema = z.object({
  code: z.string(),
  name: z.string(),
  exchange: z.string(),
  quote: quoteSchema.nullable(),
  /** Null when the range on file is for an older session than the quote. */
  dayRange: dayRangeSchema.nullable(),
  nearestExpiry: z.string().nullable(),
  expectedMove: z
    .object({
      expiry: z.string(),
      ivPct: z.number(),
      /** One standard deviation up from spot by the expiry close, in paise. */
      movePaise: z.number().int(),
      /** Provider IV, or our Black-Scholes estimate from the at-the-money prices. */
      source: z.enum(['provider', 'estimate']),
    })
    .nullable(),
});
export type IndexOverview = z.infer<typeof indexOverviewSchema>;

export const marketOverviewResponseSchema = z.object({
  indexes: z.array(indexOverviewSchema),
  health: feedHealthSchema.nullable(),
});
export type MarketOverviewResponse = z.infer<typeof marketOverviewResponseSchema>;
