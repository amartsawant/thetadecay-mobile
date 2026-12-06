// Exit checks, in precedence order. Risk exits (max loss, stop loss) come first and always win
// over every adjustment rule. P&L is before charges; charges are added by the ledger. Max loss
// counts the whole run; the stop loss, target and trailing stop count this cycle (re-entry).
import { istDate, istTime, type AmountSpec, type StrategyDefinition } from '@optiq/shared';
import {
  combinedPnl,
  cyclePnl,
  freshPrice,
  netEntryPremium,
  openPositions,
  positionPnl,
} from './market';
import { daysBetween } from './strikes';
import type { ExitReason, InstanceState, MarketView, Position } from './types';

export const RISK_EXITS: readonly ExitReason[] = ['max_loss', 'stop_loss', 'leg_stop_loss'];

/** Exits after which a definition with re-entry enters again the same day. */
export const RE_ENTRY_EXITS: readonly ExitReason[] = [
  'stop_loss',
  'profit_target',
  'trailing_stop',
];

function amountPaise(amount: AmountSpec, state: InstanceState): number {
  if (amount.kind === 'paise') return amount.paise;
  return Math.floor((Math.abs(netEntryPremium(state)) * amount.bps) / 10_000);
}

/**
 * Track the trailing stop: once the cycle's P&L reaches the activation level, remember its
 * highest point. Mutates the (cloned) state evaluate() is working on.
 */
export function trackTrailing(
  def: StrategyDefinition,
  state: InstanceState,
  market: MarketView,
): void {
  const t = def.exits.trailingStop;
  if (!t || openPositions(state).length === 0) return;
  const pnl = cyclePnl(state, market);
  if (pnl === undefined) return;
  const peak = state.peakPnlPaise ?? null;
  if (peak !== null) state.peakPnlPaise = Math.max(peak, pnl);
  else if (pnl >= amountPaise(t.activateAt, state)) state.peakPnlPaise = pnl;
}

/**
 * The first exit that applies now, if any. `riskOnly` limits it to max loss and stop loss
 * (used while paused or waiting for recovery). Undefined P&L (a stale price) never exits.
 */
export function dueExit(
  def: StrategyDefinition,
  state: InstanceState,
  market: MarketView,
  riskOnly: boolean,
): ExitReason | undefined {
  if (openPositions(state).length === 0) return undefined;
  const total = combinedPnl(state, market);
  const pnl = cyclePnl(state, market);
  if (total === undefined || pnl === undefined) return undefined;

  if (total <= -state.config.maxLossPaise) return 'max_loss';
  if (pnl <= -amountPaise(def.exits.stopLoss, state)) return 'stop_loss';
  if (riskOnly) return undefined;

  const time = istTime(market.now);
  if (def.exits.timeExit && time >= def.exits.timeExit) return 'time_exit';
  const nearest = openPositions(state)
    .map((p) => p.expiry)
    .sort()[0];
  const today = istDate(market.now);
  if (def.exits.expirySquareOff) {
    if (nearest === today && time >= def.exits.expirySquareOff) return 'expiry_square_off';
  }
  // Calendar days, so a holiday on the day before expiry moves this exit to expiry day itself.
  const dteExit = def.exits.daysToExpiryExit;
  if (dteExit && nearest && daysBetween(today, nearest) <= dteExit.days && time >= dteExit.time) {
    return 'days_to_expiry';
  }
  if (def.exits.profitTarget && pnl >= amountPaise(def.exits.profitTarget, state)) {
    return 'profit_target';
  }
  const trail = def.exits.trailingStop;
  const peak = state.peakPnlPaise ?? null;
  if (trail && peak !== null && pnl <= peak - amountPaise(trail.trail, state)) {
    return 'trailing_stop';
  }
  return undefined;
}

/**
 * Per-leg exits due now: every open leg whose own loss (or, when not `riskOnly`, profit) has
 * reached its share of that leg's entry premium. Stop losses come before targets.
 */
export function dueLegExits(
  def: StrategyDefinition,
  state: InstanceState,
  market: MarketView,
  riskOnly: boolean,
): { reason: 'leg_stop_loss' | 'leg_target'; positions: Position[] } | undefined {
  const lines = def.exits.legExits ?? [];
  if (lines.length === 0) return undefined;
  const stops: Position[] = [];
  const targets: Position[] = [];
  for (const p of openPositions(state)) {
    const line = lines.find((l) => l.legId === p.legId);
    const price = line ? freshPrice(market, p.instrumentKey) : undefined;
    if (!line || price === undefined) continue;
    const premium = p.entryPricePaise * p.quantity;
    const pnl = positionPnl(p, price);
    if (line.stopLossBps && -pnl * 10_000 >= premium * line.stopLossBps) stops.push(p);
    else if (line.targetBps && pnl * 10_000 >= premium * line.targetBps) targets.push(p);
  }
  if (stops.length > 0) return { reason: 'leg_stop_loss', positions: stops };
  if (!riskOnly && targets.length > 0) return { reason: 'leg_target', positions: targets };
  return undefined;
}
