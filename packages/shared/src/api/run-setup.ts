// How one run is set up, for "How this run is set up" on the strategy screen: the strategy as
// this run trades it (its intraday or carry choice and expiry pick applied, the same function
// the worker uses), the choices themselves, and the margin it took when it last entered.
import { z } from 'zod';
import { strategyDefinitionSchema } from '../strategy/definition';
import { expiryPickSchema } from '../strategy/expiry-pick';
import { holdingSchema } from '../strategy/holding';

export const runSetupSchema = z.object({
  /** The definition this run trades: `runDefinition` of the stored one. Null if unreadable. */
  definition: strategyDefinitionSchema.nullable(),
  /** Intraday or carry as picked at the start; null keeps the strategy as written. */
  holding: holdingSchema.nullable(),
  /** Nearest, next or monthly as picked at the start; null keeps the strategy's own rule. */
  expiryPick: expiryPickSchema.nullable(),
  /** The version of the strategy this run started on. */
  version: z.number().int(),
  /** Margin held once its latest entry had filled (an estimate); null before it enters. */
  marginAtEntryPaise: z.number().int().nullable(),
  /** The buffer every run keeps on top of its margin, in bps of that margin. */
  bufferBps: z.number().int(),
});
export type RunSetup = z.infer<typeof runSetupSchema>;
