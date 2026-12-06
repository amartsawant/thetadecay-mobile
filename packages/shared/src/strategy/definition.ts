// The strategy definition: versioned, declarative JSON built from fixed menus. It is data, never
// code, so it can be validated, frozen once used, compiled into trigger levels and replayed in a
// backtest with exactly the same meaning as live.
//
// A definition is index-neutral: distances are counted in listed strikes from the at-the-money
// strike or as a share of spot, and resolved to real strikes for the chosen index at start.
// Numbers are integers: money in paise, percentages in basis points (100 bps = 1%), multiples
// in percent (200 = 2x), times as IST "HH:MM".
import { z } from 'zod';

export const STRATEGY_SCHEMA_VERSION = 1;

const id = z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,23}$/, 'Use letters, digits, - or _');
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a 24-hour time like 09:30');
const paise = z.number().int().positive();
const bps = z.number().int().min(1).max(10_000);

export const sideSchema = z.enum(['buy', 'sell']);
export type Side = z.infer<typeof sideSchema>;

/** Which expiry a leg uses, picked from the expiries the index actually has. */
/**
 * Set on a carried run (owner decision, 1 Dec 2026): an expiry that falls on the entry day is
 * passed over, so the pick counts from the next listed expiry and the trade can be held overnight.
 */
const skip = { skipToday: z.literal(true).optional() };

export const expirySelectorSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('nearest_weekly'), ...skip }),
  z.object({ kind: z.literal('next_weekly'), ...skip }),
  z.object({ kind: z.literal('monthly'), ...skip }),
  z.object({ kind: z.literal('nth'), n: z.number().int().min(1).max(6), ...skip }),
  /**
   * The nearest monthly expiry that is `minDays` to `maxDays` calendar days away today. When none
   * is, the leg waits (the default), or with `ifNoneFits: 'nearest'` takes the listed monthly
   * expiry closest to the window (an opt-in for the user's own strategies; owner decision).
   */
  z.object({
    kind: z.literal('monthly_dte'),
    minDays: z.number().int().min(0).max(120),
    maxDays: z.number().int().min(0).max(120),
    ifNoneFits: z.enum(['wait', 'nearest']).optional(),
    ...skip,
  }),
]);
export type ExpirySelector = z.infer<typeof expirySelectorSchema>;

/**
 * How a leg's strike is chosen. `otmSteps` counts listed strikes away from the at-the-money
 * strike: positive is out of the money (higher for a call, lower for a put), negative is in the
 * money, 0 is at the money.
 */
export const strikeMethodSchema = z.discriminatedUnion('method', [
  z.object({ method: z.literal('atm'), otmSteps: z.number().int().min(-50).max(50) }),
  z.object({ method: z.literal('otm_pct'), bps }),
  z.object({ method: z.literal('fixed'), strikePaise: paise }),
  z.object({
    method: z.literal('beyond_leg'),
    legId: id,
    steps: z.number().int().min(1).max(50),
  }),
  /**
   * The listed strike whose delta is closest to this size (2500 = 0.25; calls and puts alike,
   * by absolute value). Delta is the data provider's when it sends one, otherwise a labelled
   * Black-Scholes estimate from the strike's price.
   */
  z.object({ method: z.literal('target_delta'), deltaBps: z.number().int().min(100).max(9_900) }),
  /** The listed strike whose price is closest to this premium per unit. */
  z.object({ method: z.literal('target_premium'), premiumPaise: paise }),
]);
export type StrikeMethod = z.infer<typeof strikeMethodSchema>;

export const legSchema = z.object({
  id,
  side: sideSchema,
  optionType: z.enum(['CE', 'PE']),
  lots: z.number().int().min(1).max(100),
  expiry: expirySelectorSchema,
  strike: strikeMethodSchema,
});
export type LegSpec = z.infer<typeof legSchema>;

export const weekdaySchema = z.enum(['MON', 'TUE', 'WED', 'THU', 'FRI']);
export type Weekday = z.infer<typeof weekdaySchema>;

const levelOp = z.enum(['above', 'below']);

/** A condition that must hold at the entry time, or the entry waits (until the time exit). */
export const entryConditionSchema = z.discriminatedUnion('kind', [
  /** The index is above or below a level. */
  z.object({ kind: z.literal('spot_level'), op: levelOp, paise }),
  /**
   * The legs' net premium per lot set is above or below a level: each sold leg's price minus
   * each bought leg's, times the leg's lots, per unit (a 1-lot straddle at ₹140 + ₹150 is ₹290).
   */
  z.object({ kind: z.literal('premium_level'), op: levelOp, paise }),
  /**
   * The at-the-money implied volatility on the first leg's expiry, solved from the call and put
   * prices (Black-Scholes, labelled as an estimate), is above or below a level (1500 = 15%).
   */
  z.object({
    kind: z.literal('iv_level'),
    op: levelOp,
    ivBps: z.number().int().min(100).max(20_000),
  }),
]);
export type EntryCondition = z.infer<typeof entryConditionSchema>;

export const entrySchema = z.object({
  time: hhmm,
  /** All must hold for the entry to go ahead; until then it waits. */
  conditions: z.array(entryConditionSchema).max(5).optional(),
  /**
   * After a stop loss, profit target or trailing stop closes everything, enter again the same
   * day (by the same entry rule and conditions), up to this many times a day.
   */
  reEntry: z.object({ maxPerDay: z.number().int().min(1).max(5) }).optional(),
  /** Optional day filter. Days to expiry are calendar days to the first leg's expiry. */
  days: z
    .discriminatedUnion('kind', [
      z.object({ kind: z.literal('weekdays'), weekdays: z.array(weekdaySchema).min(1).max(5) }),
      z.object({
        kind: z.literal('days_to_expiry'),
        min: z.number().int().min(0).max(90),
        max: z.number().int().min(0).max(90),
      }),
    ])
    .optional(),
});
export type EntrySpec = z.infer<typeof entrySchema>;

/**
 * A loss or profit amount: rupees, or a share of the net premium at entry. A share may go up
 * to 300% (30,000 bps), so a stop at "twice the premium collected" can be written.
 */
export const amountSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('paise'), paise }),
  z.object({ kind: z.literal('premium_pct'), bps: z.number().int().min(1).max(30_000) }),
]);
export type AmountSpec = z.infer<typeof amountSchema>;

export const exitsSchema = z.object({
  /** Required: a strategy with no stop loss is refused. Combined across all legs. */
  stopLoss: amountSchema,
  profitTarget: amountSchema.optional(),
  /** Close everything at this IST time on any day. */
  timeExit: hhmm.optional(),
  /** Close everything at this IST time on the day the nearest leg expires. */
  expirySquareOff: hhmm.optional(),
  /**
   * Close everything at `time` (IST) on the first day the nearest open leg is `days` calendar
   * days or fewer from expiry: 21 for "close at 21 days to expiry", 1 for "the day before".
   */
  daysToExpiryExit: z.object({ days: z.number().int().min(0).max(120), time: hhmm }).optional(),
  /**
   * Once the combined P&L reaches `activateAt`, close everything if it falls back by `trail`
   * from its highest point since then.
   */
  trailingStop: z.object({ activateAt: amountSchema, trail: amountSchema }).optional(),
  /**
   * Per-leg stop loss and target, each a share of that leg's entry premium (5000 = 50%): the
   * leg alone is closed when its own loss or profit reaches it. The combined exits still apply.
   */
  legExits: z
    .array(
      z.object({
        legId: id,
        stopLossBps: z.number().int().min(100).max(100_000).optional(),
        targetBps: z.number().int().min(100).max(100_000).optional(),
      }),
    )
    .max(20)
    .optional(),
});
export type ExitsSpec = z.infer<typeof exitsSchema>;

export const adjustmentModeSchema = z.enum(['automatic', 'approval', 'alert']);
export type AdjustmentMode = z.infer<typeof adjustmentModeSchema>;

export const triggerSchema = z.discriminatedUnion('kind', [
  /** Spot moves from the reference (entry, or the last completed adjustment). */
  z.object({
    kind: z.literal('spot_move'),
    direction: z.enum(['up', 'down', 'either']),
    distance: z.discriminatedUnion('unit', [
      z.object({ unit: z.literal('steps'), steps: z.number().int().min(1).max(50) }),
      z.object({ unit: z.literal('bps'), bps }),
    ]),
  }),
  /** Spot comes within N listed strikes of any open sold leg's strike. */
  z.object({ kind: z.literal('spot_near_short_strike'), steps: z.number().int().min(0).max(20) }),
  /** A leg's premium reaches a multiple of its entry price (200 = twice, 50 = half). */
  z.object({
    kind: z.literal('premium_multiple'),
    legId: id,
    multiplePct: z.number().int().min(1).max(10_000),
  }),
  /** Combined P&L before charges falls to a loss or rises to a profit. */
  z.object({
    kind: z.literal('combined_pnl'),
    when: z.enum(['loss_at_least', 'profit_at_least']),
    paise,
  }),
  z.object({ kind: z.literal('time_of_day'), time: hhmm }),
  /**
   * The position's net delta passes a limit, per lot set: the sum of each open leg's delta
   * times its lots (bought positive, sold negative), divided by the instance's lot multiplier.
   * `up` fires at +limit or more, `down` at -limit or less, `either` at both (3000 = 0.30).
   */
  z.object({
    kind: z.literal('net_delta'),
    direction: z.enum(['up', 'down', 'either']),
    deltaBps: z.number().int().min(100).max(100_000),
  }),
]);
export type TriggerSpec = z.infer<typeof triggerSchema>;

export const actionSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('close_leg'), legId: id }),
  /** Close the leg and reopen it the same number of strikes from the new at-the-money strike. */
  z.object({ kind: z.literal('roll_leg'), legId: id }),
  /** Buy a protective leg N strikes beyond an open leg, same option type. */
  z.object({
    kind: z.literal('add_hedge'),
    legId: id,
    steps: z.number().int().min(1).max(50),
    lots: z.number().int().min(1).max(100),
  }),
  z.object({ kind: z.literal('exit_all') }),
  /** Close every open leg and reopen each the same number of strikes from the new ATM strike. */
  z.object({ kind: z.literal('recenter') }),
  /**
   * Close every open sold leg and reopen it N listed strikes up or down, or in the direction
   * the index moved since the reference (entry or the last adjustment).
   */
  z.object({
    kind: z.literal('shift_sold'),
    direction: z.enum(['up', 'down', 'with_move']),
    steps: z.number().int().min(1).max(20),
  }),
  /**
   * Buy a protective leg N strikes beyond every open sold leg that has none, with the same
   * lots: a strangle becomes an iron condor, a straddle an iron fly, a sold leg a spread.
   */
  z.object({ kind: z.literal('add_wings'), steps: z.number().int().min(1).max(50) }),
  /** Add or remove lots on every open leg at the same strikes (removing all closes the leg). */
  z.object({
    kind: z.literal('scale'),
    direction: z.enum(['up', 'down']),
    lots: z.number().int().min(1).max(50),
  }),
  /**
   * Close a leg (every open leg without `legId`) and reopen it the same number of strikes from
   * at-the-money on the next listed expiry of the same kind (weekly to weekly, monthly to
   * monthly).
   */
  z.object({ kind: z.literal('roll_expiry'), legId: id.optional() }),
]);
export type ActionSpec = z.infer<typeof actionSchema>;

export const adjustmentRuleSchema = z.object({
  id,
  name: z.string().min(1).max(80),
  enabled: z.boolean(),
  /** 1 is the highest priority. Two rules firing together: the higher priority runs. */
  priority: z.number().int().min(1).max(99),
  cooldownMinutes: z
    .number()
    .int()
    .min(0)
    .max(24 * 60),
  maxRuns: z.number().int().min(1).max(50),
  trigger: triggerSchema,
  action: actionSchema,
});
export type AdjustmentRule = z.infer<typeof adjustmentRuleSchema>;

export const strategyDefinitionSchema = z.object({
  schemaVersion: z.literal(STRATEGY_SCHEMA_VERSION),
  name: z.string().min(1).max(80),
  description: z.string().max(500).optional(),
  legs: z.array(legSchema).min(1).max(20),
  entry: entrySchema,
  exits: exitsSchema,
  /** The mode a new instance starts with; the user can change it per instance. */
  defaultMode: adjustmentModeSchema,
  adjustments: z.array(adjustmentRuleSchema).max(50),
});
export type StrategyDefinition = z.infer<typeof strategyDefinitionSchema>;
