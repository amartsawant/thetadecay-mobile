// The engine's own types. Everything is plain data so the state can be snapshotted as JSON,
// replayed from the journal, and compared in tests. Money in paise, quantity in units (lots
// times lot size), times in epoch milliseconds (UTC).
import type { InstanceStatus } from '@optiq/config';
import type { ActionSpec, AdjustmentMode, Side } from '@optiq/shared';

export type Quote = {
  pricePaise: number;
  exchangeTs: number;
  /** The data provider's delta per unit, when it sends one (options only). */
  delta?: number;
};

/** One expiry the index lists today, with its sorted strikes and lot size. */
export type ExpiryListing = { date: string; lotSize: number; strikesPaise: readonly number[] };

/** What the engine can see of the market at one moment. Built by the caller; never fetched. */
export type MarketView = {
  now: number;
  /** Is the exchange session open right now (from the exchange calendar)? */
  sessionOpen: boolean;
  /**
   * The index price older than this, by exchange time, is stale and must not drive any action.
   * A silent index means the feed itself has stopped.
   */
  freshnessLimitMs: number;
  /**
   * The same for every other instrument (the option legs), when set; otherwise the limit above.
   * An option can go many seconds without a trade while the feed is healthy, so its last traded
   * price stays usable for longer (owner decision, 2 Dec 2026).
   */
  legFreshnessLimitMs?: number;
  spotKey: string;
  /** Sorted by date, nearest first. */
  expiries: readonly ExpiryListing[];
  quotes: Readonly<Record<string, Quote>>;
};

export type InstanceConfig = {
  instanceId: string;
  index: string;
  mode: AdjustmentMode;
  /** The capital this instance may use; checked by the paper-trading guardrails. */
  capitalPaise: number;
  /** Combined loss, before charges, at which everything is closed. */
  maxLossPaise: number;
  maxLots: number;
  /** Every leg's and hedge's lots are multiplied by this (1 when absent, as in old snapshots). */
  lotMultiplier?: number;
};

export type Position = {
  /** Unique per opened position: the leg id plus a generation, like `L1#2`. */
  positionId: string;
  legId: string;
  instrumentKey: string;
  side: Side;
  optionType: 'CE' | 'PE';
  expiry: string;
  strikePaise: number;
  quantity: number;
  lots: number;
  entryPricePaise: number;
  /** Listed strikes out of the money at entry; a roll keeps this distance. */
  otmSteps: number;
  open: boolean;
};

export type OrderRequest = {
  /** Idempotency key of this leg order. A restart re-sends the same key, never a new one. */
  legKey: string;
  positionId: string;
  legId: string;
  instrumentKey: string;
  side: Side;
  quantity: number;
  lots: number;
  optionType: 'CE' | 'PE';
  expiry: string;
  strikePaise: number;
  /** Opening a new position, or closing an existing one. */
  effect: 'open' | 'close';
  otmSteps: number;
};

export type ExitReason =
  | 'max_loss'
  | 'stop_loss'
  | 'profit_target'
  | 'time_exit'
  | 'expiry_square_off'
  | 'days_to_expiry'
  | 'trailing_stop'
  /** Per-leg exits close that leg only; the strategy carries on while other legs are open. */
  | 'leg_stop_loss'
  | 'leg_target'
  | 'user_stop'
  | 'emergency_exit';

/** Market values a decision was based on, stored with it in the journal. */
export type DecisionInputs = {
  at: number;
  spotPaise: number | null;
  pnlPaise: number | null;
  prices: Readonly<Record<string, number>>;
};

export type Intent =
  | { kind: 'enter'; key: string; orders: OrderRequest[]; inputs: DecisionInputs }
  | {
      kind: 'adjust';
      key: string;
      ruleId: string;
      orders: OrderRequest[];
      inputs: DecisionInputs;
      reason: string;
    }
  | {
      kind: 'propose';
      key: string;
      ruleId: string;
      orders: OrderRequest[];
      inputs: DecisionInputs;
      reason: string;
    }
  | {
      kind: 'exit';
      key: string;
      reason: ExitReason;
      orders: OrderRequest[];
      inputs: DecisionInputs;
    }
  | {
      kind: 'proposal_closed';
      key: string;
      ruleId?: string;
      outcome: 'expired' | 'skipped' | 'refused';
      message: string;
      inputs: DecisionInputs;
    }
  | { kind: 'retry_leg'; key: string; order: OrderRequest }
  | { kind: 'cancel_legs'; key: string; legKeys: string[] }
  | {
      kind: 'alert';
      key: string;
      code: AlertCode;
      message: string;
      inputs: DecisionInputs;
      /** Alert-only rules: which rule fired, so the user can act on it by hand. */
      ruleId?: string;
    };

export type AlertCode =
  | 'prices_stale'
  | 'exit_pending_stale'
  | 'strike_unavailable'
  | 'rule_alert'
  | 'recovery_required'
  | 'lot_cap'
  | 'insufficient_capital'
  | 'manual_not_possible';

export type LegStatus = 'pending' | 'filled' | 'failed' | 'cancelled';

/** The order batch in flight. Only one at a time, so decisions never overlap. */
export type InFlight = {
  key: string;
  kind: 'enter' | 'adjust' | 'exit' | 'propose';
  ruleId?: string;
  /** Proposals only: when it was made, why, and each order's price then (for the guard). */
  proposedAt?: number;
  reason?: string;
  proposedPrices?: Record<string, number>;
  exitReason?: ExitReason;
  /** An exit after which the strategy enters again the same day (the definition's re-entry). */
  reEnter?: boolean;
  /** Spot when the decision was made; becomes the new reference once the batch completes. */
  spotPaise: number;
  legs: Array<{ order: OrderRequest; status: LegStatus; retries: number }>;
};

export type RuleState = {
  runs: number;
  lastFiredAt: number | null;
  /** Fires only when armed; disarmed on firing, re-armed once its condition is false again. */
  armed: boolean;
  /** Reference spot when it last fired. A spot-move rule re-arms once the reference moves. */
  firedAtRefPaise: number | null;
};

export type InstanceState = {
  config: InstanceConfig;
  status: InstanceStatus;
  /** Journal sequence; the caller bumps it for every event applied. */
  seq: number;
  entered: boolean;
  /** Spot at entry, reset after each completed adjustment; spot-move triggers measure from it. */
  referenceSpotPaise: number | null;
  positions: Position[];
  realisedPnlPaise: number;
  rules: Record<string, RuleState>;
  inFlight: InFlight | null;
  /** Generation counter per leg id, for unique position ids. */
  generations: Record<string, number>;
  /** Why the instance is stopping, once the user stops it or presses Emergency exit. */
  stopReason: 'user_stop' | 'emergency_exit' | null;
  /** Alerts already raised and still true, so one condition alerts once. */
  activeAlerts: AlertCode[];
  /**
   * User requests that need fresh prices, so they wait for the next evaluation. Optional so
   * snapshots written before Phase 4 still load.
   */
  approvedKey?: string | null;
  manualRequest?: ActionSpec | null;
  retryRequested?: boolean;
  /**
   * Realised P&L when this cycle entered. Stop loss, target, trailing stop and combined-P&L
   * rules measure the cycle's own P&L from it, so a re-entry starts from zero. Max loss counts
   * the whole run. Optional: 0 for snapshots written before re-entry existed.
   */
  cycleBasePaise?: number;
  /** Highest cycle P&L since the trailing stop activated; null until it does. */
  peakPnlPaise?: number | null;
  /** Re-entries made on an IST day, for the per-day limit. */
  reEntries?: { date: string; count: number };
  /** The legs of the last batch that could not finish, for the "retry missing legs" choice. */
  /**
   * The last entry the capital check refused, so the entry waits before trying again and the
   * app can say why it has not entered. Cleared when an entry fills. Optional: absent in older
   * snapshots.
   */
  entryRefused?: {
    at: number;
    reason: string;
    /** Margin (or capital) the entry needed, and what was there, when known. */
    neededPaise: number | null;
    limitPaise: number | null;
  } | null;
  failedBatch?: {
    kind: InFlight['kind'];
    ruleId?: string;
    exitReason?: ExitReason;
    orders: OrderRequest[];
  } | null;
};

export type EvaluateResult = { state: InstanceState; intents: Intent[] };
