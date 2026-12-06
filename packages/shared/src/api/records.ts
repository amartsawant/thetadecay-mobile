// The phone runs the user's strategies and writes every result to the server first (the server
// is the source of truth). These are the shapes of that exchange: the run lease (one phone runs
// a user's strategies at a time), the record changes the phone sends in order, and the recent
// records the phone keeps a read-only copy of.
//
// Each change carries the instance's revision: the server applies revision n+1 on top of n,
// skips one it already has (a resend after a dropped reply), and refuses a gap. Journal events
// carry their sequence numbers; orders, fills and ledger lines carry unique keys.
import { z } from 'zod';
import { holdingSchema } from '../strategy/holding';

const paise = z.number().int();
const key = z.string().min(1).max(300);
const text = z.string().max(2000);

export const runLeaseRequestSchema = z.object({
  /** Take the lease from another phone that holds it (the user chose to run here instead). */
  takeOver: z.boolean().default(false),
});
export type RunLeaseRequest = z.infer<typeof runLeaseRequestSchema>;

export const runLeaseResponseSchema = z.discriminatedUnion('held', [
  z.object({ held: z.literal(true), leaseId: z.string(), expiresAt: z.string() }),
  z.object({
    held: z.literal(false),
    /** The other phone that runs the strategies now, and until when its lease lasts. */
    holder: z.object({
      platform: z.string(),
      model: z.string().nullable(),
      lastSeenAt: z.string(),
    }),
    expiresAt: z.string(),
  }),
]);
export type RunLeaseResponse = z.infer<typeof runLeaseResponseSchema>;

export const orderStatusSchema = z.enum(['filled', 'cancelled', 'rejected']);

export const recordOrderSchema = z.object({
  legKey: key,
  positionId: z.string().max(100),
  legId: z.string().max(100),
  instrumentKey: z.string().max(100),
  side: z.enum(['buy', 'sell']),
  quantity: z.number().int().positive(),
  lots: z.number().int().positive(),
  optionType: z.enum(['CE', 'PE']),
  expiry: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  strikePaise: paise,
  effect: z.enum(['open', 'close']),
  otmSteps: z.number().int(),
});

export const recordFillSchema = z.object({
  legKey: key,
  pricePaise: paise,
  referencePricePaise: paise,
  slippagePaise: paise,
  quantity: z.number().int().positive(),
  charges: z.record(z.string(), z.number()),
  modelVersion: z.string().max(50),
  priceExchangeTs: z.number().int(),
});

export const recordLedgerKindSchema = z.enum([
  'realised_pnl',
  'settlement',
  'charge',
  'margin_block',
  'margin_release',
]);

export const recordChangeSchema = z.object({
  instanceId: z.string().min(1).max(100),
  /** This change's revision: the server's stored revision plus one. */
  rev: z.number().int().positive(),
  /** The journal sequence before this change; its events take the next numbers. */
  baseSeq: z.number().int().min(0),
  /** When the decision was made (UTC ms): the minute close it was decided on. */
  at: z.number().int(),
  events: z.array(z.object({ type: z.string().min(1).max(50), payload: z.unknown() })).max(50),
  newOrders: z
    .object({ intentKey: key, orders: z.array(recordOrderSchema).min(1).max(20) })
    .optional(),
  orderStatus: z
    .array(z.object({ legKey: key, status: orderStatusSchema, reason: text.optional() }))
    .max(40)
    .optional(),
  fill: recordFillSchema.optional(),
  ledger: z
    .array(z.object({ key, kind: recordLedgerKindSchema, amountPaise: paise, note: text }))
    .max(10)
    .optional(),
  /** Things worth telling the user (alerts, proposals, finished adjustments), for push later. */
  notify: z
    .array(z.object({ key, type: z.string().max(60), message: text }))
    .max(10)
    .optional(),
  /** The run's new intraday or carry choice, when this change switched it. */
  holding: holdingSchema.optional(),
  /** A queued user command this change applied, and what came of it. */
  command: z.object({ id: z.string().max(40), result: text }).optional(),
  /** The run's status and full engine state after the change. */
  status: z.string().max(30),
  state: z.record(z.string(), z.unknown()),
});
export type RecordChange = z.infer<typeof recordChangeSchema>;

export const recordsRequestSchema = z.object({
  leaseId: z.string().min(1).max(100),
  changes: z.array(recordChangeSchema).min(1).max(50),
});
export type RecordsRequest = z.infer<typeof recordsRequestSchema>;

export const recordsResponseSchema = z.object({
  /** Per change, in order: written now, or already there from an earlier send. */
  results: z.array(
    z.object({
      instanceId: z.string(),
      rev: z.number().int(),
      outcome: z.enum(['applied', 'duplicate']),
    }),
  ),
});
export type RecordsResponse = z.infer<typeof recordsResponseSchema>;

/** A run as the phone needs it to carry on: its definition, revision and last state. */
export const runStateSchema = z.object({
  id: z.string(),
  definitionId: z.string(),
  definition: z.unknown(),
  index: z.string(),
  mode: z.string(),
  capitalPaise: paise,
  maxLossPaise: paise,
  maxLots: z.number().int(),
  lotMultiplier: z.number().int(),
  holding: z.string().nullable(),
  expiryPick: z.string().nullable(),
  status: z.string(),
  rev: z.number().int(),
  seq: z.number().int(),
  state: z.record(z.string(), z.unknown()).nullable(),
  /** User commands queued and not yet applied, oldest first. */
  commands: z.array(z.object({ id: z.string(), request: z.unknown(), createdAt: z.string() })),
  createdAt: z.string(),
});
export type RunState = z.infer<typeof runStateSchema>;

export const runStatesResponseSchema = z.object({
  runs: z.array(runStateSchema),
  /** The user's paper settings (their own figures; empty means the defaults). */
  paperOverrides: z.record(z.string(), z.number()),
  /** Ledger totals the capital check needs: everything, and margin held, per run and overall. */
  ledger: z.object({
    totalPaise: paise,
    marginInUsePaise: paise,
    marginByRun: z.record(z.string(), paise),
  }),
});
export type RunStatesResponse = z.infer<typeof runStatesResponseSchema>;

export const recentRecordsResponseSchema = z.object({
  since: z.string(),
  events: z.array(
    z.object({
      instanceId: z.string(),
      seq: z.number().int(),
      type: z.string(),
      payload: z.unknown(),
      createdAt: z.string(),
    }),
  ),
  fills: z.array(
    z.object({
      instanceId: z.string(),
      legKey: z.string(),
      instrumentKey: z.string(),
      side: z.string(),
      quantity: z.number().int(),
      pricePaise: paise,
      chargesPaise: paise,
      filledAt: z.string(),
    }),
  ),
  ledger: z.array(
    z.object({
      id: z.number().int(),
      instanceId: z.string().nullable(),
      kind: z.string(),
      amountPaise: paise,
      note: z.string(),
      createdAt: z.string(),
    }),
  ),
});
export type RecentRecordsResponse = z.infer<typeof recentRecordsResponseSchema>;
