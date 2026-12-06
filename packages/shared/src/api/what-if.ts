// What one adjustment rule would do on today's prices: the builder graph's dotted lines and the
// full-screen rule replay. Shared by the builder preview and the start preview.
import { z } from 'zod';

const paise = z.number().int().min(0);

/** One leg of the position a rule would leave, for its dotted line on the graph. */
const whatIfLegSchema = z.object({
  side: z.enum(['buy', 'sell']),
  optionType: z.enum(['CE', 'PE']),
  strikePaise: paise,
  quantity: z.number().int(),
  /** The entry price: the real one for a leg kept, a model estimate for a leg the rule opens. */
  entryPricePaise: paise,
  expiry: z.string(),
});

/**
 * What one adjustment rule would do, worked out from the legs on today's prices: the index level
 * where it first fires going up or down from now (exact for index-level triggers, a pricing-model
 * estimate for premium, P&L and delta triggers), the orders it would place, and the position it
 * would leave, with the P&L locked in by what it closes. The move is assumed to happen now; the
 * prices it trades at are Black-Scholes estimates at the legs' implied volatility.
 */
export const whatIfSchema = z.discriminatedUnion('drawn', [
  z.object({
    drawn: z.literal(true),
    ruleId: z.string(),
    ruleName: z.string(),
    /** Which way the index moves to fire it; 'now' when it would fire at today's level. */
    direction: z.enum(['up', 'down', 'now']),
    triggerSpotPaise: paise,
    /** True when the level comes from the pricing model rather than the index alone. */
    estimatedLevel: z.boolean(),
    changes: z.array(
      z.object({
        effect: z.enum(['open', 'close']),
        legId: z.string(),
        side: z.enum(['buy', 'sell']),
        optionType: z.enum(['CE', 'PE']),
        strikePaise: paise,
        lots: z.number().int(),
        /** Units traded: lots times the lot size. */
        quantity: z.number().int(),
        pricePaise: paise,
      }),
    ),
    legs: z.array(whatIfLegSchema),
    /** P&L before charges locked in by the legs the rule closes. */
    realisedPaise: z.number().int(),
    /** Open P&L of the starting position at the fire level, before the rule trades. */
    openPnlPaise: z.number().int(),
    /** Net delta in rupees per index point, before and after the rule (model). */
    netDeltaBefore: z.number(),
    netDeltaAfter: z.number(),
    /** For a premium trigger: the watched leg's entry price and its price at the fire level. */
    watched: z
      .object({
        legId: z.string(),
        optionType: z.enum(['CE', 'PE']),
        strikePaise: paise,
        entryPricePaise: paise,
        pricePaise: paise,
      })
      .nullable(),
  }),
  z.object({
    drawn: z.literal(false),
    ruleId: z.string(),
    ruleName: z.string(),
    reason: z.string(),
  }),
]);
export type WhatIf = z.infer<typeof whatIfSchema>;
