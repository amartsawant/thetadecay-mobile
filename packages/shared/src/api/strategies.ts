// Request and response shapes for strategies, strategy instances, paper orders and the ledger.
// Shared by the API (validates) and the web app (types). Money in paise; times ISO strings (UTC).
import { z } from 'zod';
import { greeksSchema } from '../market';
import {
  actionSchema,
  adjustmentModeSchema,
  strategyDefinitionSchema,
} from '../strategy/definition';
import { strategyHorizonSchema } from '../strategy/horizon';
import { holdingSchema } from '../strategy/holding';
import { expiryPickSchema } from '../strategy/expiry-pick';
import { runSetupSchema } from './run-setup';
import { whatIfSchema } from './what-if';

const paise = z.number().int();

/**
 * The payoff-at-expiry shape for a list's small picture: illustrative legs around a made-up
 * index level (`strategyShape`), never shown as numbers. Null when it cannot be drawn.
 */
export const strategyShapeSchema = z
  .object({
    spotPaise: paise,
    legs: z.array(
      z.object({
        side: z.enum(['buy', 'sell']),
        optionType: z.enum(['CE', 'PE']),
        strikePaise: paise,
        quantity: z.number().int(),
        entryPricePaise: paise,
      }),
    ),
  })
  .nullable();
export type StrategyShape = z.infer<typeof strategyShapeSchema>;

export const strategySummarySchema = z.object({
  id: z.string(),
  code: z.string(),
  version: z.number().int(),
  name: z.string(),
  description: z.string().nullable(),
  /** test, unapproved or approved: shown as a label, so nobody mistakes a placeholder. */
  status: z.string(),
  readyMade: z.boolean(),
  defaultMode: adjustmentModeSchema,
  legs: z.number().int(),
  rules: z.number().int(),
  /** False for a strategy with no adjustment rules (it only enters and exits). */
  supportsAdjustments: z.boolean(),
  /** Its list on the Ready-made tab, worked out from the definition. */
  horizon: strategyHorizonSchema,
  /** Intraday or carry, the holding a run is suggested to start with. */
  holding: holdingSchema.default('carry'),
  /** Sells more than it buys of some option and expiry: its loss is not capped. */
  uncappedLoss: z.boolean().default(false),
  /** When it enters and exits, one short line in trading terms (`timingLine`). */
  timing: z.string().default(''),
  /** The payoff-at-expiry shape for the list's small picture (`strategyShape`). */
  shape: strategyShapeSchema,
});
export type StrategySummary = z.infer<typeof strategySummarySchema>;

export const strategyListResponseSchema = z.object({ strategies: z.array(strategySummarySchema) });
export type StrategyListResponse = z.infer<typeof strategyListResponseSchema>;

export const strategyDetailResponseSchema = z.object({
  strategy: strategySummarySchema,
  definition: strategyDefinitionSchema,
});
export type StrategyDetailResponse = z.infer<typeof strategyDetailResponseSchema>;

export const createInstanceRequestSchema = z.object({
  definitionId: z.string().min(1).max(100),
  index: z.string().regex(/^[A-Z0-9]{1,20}$/),
  mode: adjustmentModeSchema.optional(),
  /** Ignored: runs draw on the main paper fund. Accepted so older clients still work. */
  capitalPaise: paise.positive().optional(),
  maxLossPaise: paise.positive(),
  /** Trade this many times the strategy's lots (1 when absent). The lot cap still applies. */
  lots: z.number().int().min(1).max(100).optional(),
  /** Intraday or carry; absent keeps the strategy as written. */
  holding: holdingSchema.optional(),
  /** Nearest, next or monthly expiry; absent keeps the strategy's own expiry choice. */
  expiryPick: expiryPickSchema.optional(),
});
export type CreateInstanceRequest = z.infer<typeof createInstanceRequestSchema>;

/** The start screen's review step: what the strategy would do if it entered right now. */
export const startPreviewRequestSchema = z.object({
  definitionId: z.string().min(1).max(100),
  index: z.string().regex(/^[A-Z0-9]{1,20}$/),
  lots: z.number().int().min(1).max(100).optional(),
  holding: holdingSchema.optional(),
  expiryPick: expiryPickSchema.optional(),
});
export type StartPreviewRequest = z.infer<typeof startPreviewRequestSchema>;

/**
 * What the pricing model adds to a set of legs (Phase 6 PR A). IV and Greeks are the data
 * provider's where it sends them, otherwise a Black-Scholes estimate, and `method` says so.
 * Ranges and odds are model estimates, never forecasts. Greeks are per index point; theta in
 * rupees per day; vega in rupees per 1 point of IV.
 */
export const pricingSummarySchema = z.object({
  /** One entry per leg, in the same order as the legs it was computed for. */
  legs: z.array(
    z.object({
      ivPct: z.number().nullable(),
      greeks: greeksSchema.nullable(),
      source: z.enum(['provider', 'estimate']),
    }),
  ),
  /** The position's Greeks (signed by side, times quantity). Null when a leg has none. */
  net: greeksSchema.nullable(),
  /** Where the IV and Greeks came from across all legs. */
  source: z.enum(['provider', 'estimate', 'mixed', 'none']),
  /** Plain description of the model, shown under the figures. */
  method: z.string(),
  status: z.string(),
  rateBps: z.number().int(),
  /** The time the curve and the odds are computed for, ISO. */
  valuedAt: z.string(),
  /** IV used for the range and the odds: the leg nearest the index. */
  referenceIvPct: z.number().nullable(),
  /** Index levels one standard deviation either side by the nearest expiry. */
  oneSd: z.object({ lowPaise: paise, highPaise: paise }).nullable(),
  /** Estimated chance of profit at expiry before charges, in basis points. */
  chanceOfProfitBps: z.number().int().nullable(),
});
export type PricingSummary = z.infer<typeof pricingSummarySchema>;

export const startPreviewResponseSchema = z.object({
  /** Legs resolved against today's listing and spot. Empty when they cannot be placed now. */
  legs: z.array(
    z.object({
      legId: z.string(),
      side: z.enum(['buy', 'sell']),
      optionType: z.enum(['CE', 'PE']),
      expiry: z.string(),
      strikePaise: paise,
      lots: z.number().int(),
      quantity: z.number().int(),
      pricePaise: paise.nullable(),
    }),
  ),
  spotPaise: paise.nullable(),
  /** Exchange time of the spot price used, ISO. Null without a price. */
  pricesAt: z.string().nullable(),
  /** True when a price is older than the freshness limit (or from the last close). */
  pricesStale: z.boolean(),
  /**
   * Where the prices come from: live; the last traded prices of the last session while the
   * market is closed (weekend, holiday, outside hours), used as the current prices with a note;
   * or stale while the market should be open (a feed problem).
   */
  pricesFrom: z.enum(['live', 'last_session', 'stale']),
  /**
   * Set when no expiry fits the strategy today (a monthly days-to-expiry leg): the next dates it
   * can enter and the expiry it would use. The legs and figures then preview that trade.
   */
  nextWindow: z
    .object({ expiry: z.string(), opensOn: z.string(), closesOn: z.string() })
    .nullable(),
  /**
   * The expiry the first leg trades and its calendar days left, and the expiries the user may
   * pick for this run (empty when the strategy keeps its own days-to-expiry rule).
   */
  expiry: z
    .object({
      date: z.string(),
      daysLeft: z.number().int(),
      picks: z.array(
        z.object({ pick: expiryPickSchema, date: z.string(), daysLeft: z.number().int() }),
      ),
    })
    .nullable()
    .default(null),
  /** When the run can next enter by its entry time and day rule; null if not in sight. */
  nextEntry: z
    .object({ date: z.string(), time: z.string(), today: z.boolean() })
    .nullable()
    .default(null),
  /** Premium collected (positive) or paid (negative) at these prices, before charges. */
  netPremiumPaise: paise.nullable(),
  /** Estimated margin at entry, from the paper margin model (an estimate). */
  marginPaise: paise.nullable(),
  /** Estimated charges for the entry orders (an estimate). */
  chargesPaise: paise.nullable(),
  /** Problems that block the start, or explain why legs could not be shown. */
  /** `blocking` issues stop the start; the others only explain (for example, "waits for its window"). */
  issues: z.array(z.object({ code: z.string(), message: z.string(), blocking: z.boolean() })),
  plan: z.object({ ok: z.boolean(), used: z.number().int(), limit: z.number().int() }),
  /** IV, Greeks, range and odds for the legs; null when the legs or their prices are missing. */
  pricing: pricingSummarySchema.nullable(),
  /**
   * The main-fund check: no capital is set per run. The entry needs its margin, a buffer on top
   * for adjustments, and charges, out of what is free in the paper fund. Null without prices.
   */
  funds: z
    .object({
      marginPaise: paise,
      bufferPaise: paise,
      chargesPaise: paise,
      needPaise: paise,
      /** Available money less the buffers other runs keep; may be negative. */
      freePaise: paise,
      /** 0 when the entry fits. */
      shortPaise: paise,
      bufferPct: z.number(),
      /** Suggested fixes when short, in plain words. */
      fixes: z.array(z.string()),
    })
    .nullable()
    .default(null),
  /** Maximum loss to pre-fill: the stop loss plus a cushion. Null when it cannot be worked out. */
  suggestedMaxLossPaise: paise.nullable().default(null),
  /** Each enabled rule's replay on today's prices; empty without rules or without priced legs. */
  whatIf: z.array(whatIfSchema).default([]),
});
export type StartPreviewResponse = z.infer<typeof startPreviewResponseSchema>;

export const instanceCommandSchema = z.enum(['pause', 'resume', 'stop', 'emergency_exit']);
export type InstanceCommand = z.infer<typeof instanceCommandSchema>;

/**
 * What the user can ask of a running strategy. Lifecycle commands, approving or skipping the
 * current proposal, a manual adjustment from the fixed action menu, and the two Needs-your-help
 * choices that carry on (closing everything is `emergency_exit`).
 */
export const instanceCommandRequestSchema = z.discriminatedUnion('command', [
  z.object({ command: instanceCommandSchema }),
  z.object({ command: z.literal('approve'), proposalKey: z.string().min(1).max(200) }),
  z.object({ command: z.literal('skip'), proposalKey: z.string().min(1).max(200) }),
  z.object({ command: z.literal('manual'), action: actionSchema }),
  z.object({ command: z.literal('retry_missing') }),
  z.object({ command: z.literal('resume_as_is') }),
  /** Try a refused entry again now, instead of waiting for the next automatic try. */
  z.object({ command: z.literal('retry_entry') }),
  /** Switch this run between intraday and carry; the strategy itself does not change. */
  z.object({ command: z.literal('set_holding'), holding: holdingSchema }),
]);
export type InstanceCommandRequest = z.infer<typeof instanceCommandRequestSchema>;

export const positionViewSchema = z.object({
  positionId: z.string(),
  legId: z.string(),
  instrumentKey: z.string(),
  side: z.enum(['buy', 'sell']),
  optionType: z.enum(['CE', 'PE']),
  strikePaise: paise,
  expiry: z.string(),
  quantity: z.number().int(),
  lots: z.number().int(),
  entryPricePaise: paise,
  /** Last price from the feed, when there is one. Open P&L is marked at it. */
  lastPricePaise: paise.nullable(),
});

export const instanceSummarySchema = z.object({
  id: z.string(),
  definitionId: z.string(),
  /** The strategy's newest title, so a run reads the same as the strategy in the lists. */
  strategyName: z.string(),
  strategyStatus: z.string(),
  /** The run's own version, drawn as the list's small picture. */
  shape: strategyShapeSchema.default(null),
  uncappedLoss: z.boolean().default(false),
  index: z.string(),
  mode: adjustmentModeSchema,
  status: z.string(),
  capitalPaise: paise,
  maxLossPaise: paise,
  lotMultiplier: z.number().int(),
  realisedPnlPaise: paise,
  /** Open legs marked at their last price, before charges. Null when a price is missing. */
  openPnlPaise: paise.nullable(),
  positions: z.array(positionViewSchema),
  alerts: z.array(z.string()),
  /** A command queued for the strategy worker and not yet applied. */
  pendingCommand: z.string().nullable(),
  /** An adjustment proposal is waiting for the user's answer. */
  awaitingApproval: z.boolean(),
  /**
   * Why a Ready strategy has not entered: its last entry was refused by the capital check (and
   * when it tries again), and the next day its rules allow an entry (IST date and time; null
   * when no listed expiry fits). Null once it has entered, or for any other status.
   */
  waiting: z
    .object({
      refused: z
        .object({
          at: z.string(),
          reason: z.string(),
          neededPaise: paise.nullable(),
          limitPaise: paise.nullable(),
          retryAt: z.string(),
        })
        .nullable(),
      nextEntry: z.object({ date: z.string(), time: z.string(), today: z.boolean() }).nullable(),
    })
    .nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type InstanceSummary = z.infer<typeof instanceSummarySchema>;

export const instanceListResponseSchema = z.object({ instances: z.array(instanceSummarySchema) });
export type InstanceListResponse = z.infer<typeof instanceListResponseSchema>;

export const journalEventSchema = z.object({
  seq: z.number().int(),
  type: z.string(),
  createdAt: z.string(),
  payload: z.unknown(),
});

export const ruleProgressSchema = z.object({
  ruleId: z.string(),
  runs: z.number().int(),
  lastFiredAt: z.string().nullable(),
});

/** Descriptive numbers for a finished strategy. Never a claim about what caused them. */
export const instanceReportSchema = z.object({
  trades: z.number().int(),
  wins: z.number().int(),
  losses: z.number().int(),
  averageWinPaise: paise.nullable(),
  averageLossPaise: paise.nullable(),
  realisedPnlPaise: paise,
  chargesPaise: paise,
  netPnlPaise: paise,
  adjustments: z.number().int(),
  /** Lowest point of realised P&L after charges, from its running peak. 0 or negative. */
  maxDrawdownPaise: paise,
});
export type InstanceReport = z.infer<typeof instanceReportSchema>;

const orderLegSchema = z.object({
  legId: z.string(),
  instrumentKey: z.string(),
  side: z.enum(['buy', 'sell']),
  effect: z.enum(['open', 'close']),
  optionType: z.enum(['CE', 'PE']),
  strikePaise: paise,
  quantity: z.number().int(),
  lots: z.number().int(),
});

/** The adjustment waiting for the user's answer, with the prices it was based on. */
export const proposalViewSchema = z.object({
  key: z.string(),
  ruleId: z.string().nullable(),
  reason: z.string(),
  proposedAt: z.string(),
  expiresAt: z.string(),
  /** Already approved by the user and waiting for fresh prices to send. */
  approved: z.boolean(),
  orders: z.array(orderLegSchema.extend({ proposedPricePaise: paise.nullable() })),
});
export type ProposalView = z.infer<typeof proposalViewSchema>;

export const instanceDetailResponseSchema = z.object({
  instance: instanceSummarySchema,
  proposal: proposalViewSchema.nullable(),
  /** Needs your help: the legs of the batch that did not go through. */
  failedLegs: z.array(orderLegSchema),
  /** A manual adjustment or retry the user asked for, waiting for fresh prices. */
  requestPending: z.boolean(),
  /** Margin this strategy blocks now, from the ledger (an estimate). */
  marginInUsePaise: paise,
  definition: strategyDefinitionSchema.nullable(),
  /** How this run is set up: the definition as it trades it, its choices and its margin. */
  run: runSetupSchema,
  rules: z.array(ruleProgressSchema),
  report: instanceReportSchema,
  events: z.array(journalEventSchema),
  /** IV, Greeks, range and odds for the open legs, in the order of `instance.positions`. */
  pricing: pricingSummarySchema.nullable(),
});
export type InstanceDetailResponse = z.infer<typeof instanceDetailResponseSchema>;

export const orderViewSchema = z.object({
  id: z.string(),
  instanceId: z.string(),
  instrumentKey: z.string(),
  side: z.enum(['buy', 'sell']),
  effect: z.enum(['open', 'close']),
  quantity: z.number().int(),
  status: z.string(),
  reason: z.string().nullable(),
  createdAt: z.string(),
  fill: z
    .object({
      pricePaise: paise,
      slippagePaise: paise,
      chargesPaise: paise,
      filledAt: z.string(),
    })
    .nullable(),
});
export type OrderView = z.infer<typeof orderViewSchema>;
export const orderListResponseSchema = z.object({ orders: z.array(orderViewSchema) });
export type OrderListResponse = z.infer<typeof orderListResponseSchema>;

export const balancesSchema = z.object({
  capitalPaise: paise,
  realisedPnlPaise: paise,
  chargesPaise: paise,
  marginInUsePaise: paise,
  availablePaise: paise,
});

export const ledgerResponseSchema = z.object({
  balances: balancesSchema,
  entries: z.array(
    z.object({
      id: z.string(),
      kind: z.string(),
      amountPaise: paise,
      /** Available capital after this entry. */
      balancePaise: paise,
      note: z.string(),
      instanceId: z.string().nullable(),
      createdAt: z.string(),
    }),
  ),
  /** The estimates behind fills, charges and margin, with whether the owner has approved them. */
  assumptions: z.array(
    z.object({ name: z.string(), version: z.string(), status: z.string(), detail: z.string() }),
  ),
});
export type LedgerResponse = z.infer<typeof ledgerResponseSchema>;
