// Reading prices out of a MarketView, with staleness, and the P&L sums every rule shares.
import type { DecisionInputs, InstanceState, MarketView, Position } from './types';

/** How old, by exchange time, a price for `key` may be: the index's limit, or the legs'. */
export function freshnessLimit(market: MarketView, key: string): number {
  if (key === market.spotKey) return market.freshnessLimitMs;
  return market.legFreshnessLimitMs ?? market.freshnessLimitMs;
}

/** The price of an instrument if it is fresh, otherwise undefined. Missing counts as stale. */
export function freshPrice(market: MarketView, key: string): number | undefined {
  const q = market.quotes[key];
  if (!q) return undefined;
  if (market.now - q.exchangeTs > freshnessLimit(market, key)) return undefined;
  if (q.exchangeTs > market.now + market.freshnessLimitMs) return undefined;
  return q.pricePaise;
}

export function openPositions(state: InstanceState): Position[] {
  return state.positions.filter((p) => p.open);
}

/** Unrealised P&L of one open position at a price. A sold leg gains when the price falls. */
export function positionPnl(p: Position, pricePaise: number): number {
  const diff = pricePaise - p.entryPricePaise;
  return (p.side === 'buy' ? diff : -diff) * p.quantity;
}

/**
 * Combined P&L before charges: realised plus every open leg marked at a fresh price.
 * Undefined when any open leg has no fresh price, because a guess must never drive an action.
 */
export function combinedPnl(state: InstanceState, market: MarketView): number | undefined {
  let total = state.realisedPnlPaise;
  for (const p of openPositions(state)) {
    const price = freshPrice(market, p.instrumentKey);
    if (price === undefined) return undefined;
    total += positionPnl(p, price);
  }
  return total;
}

/** This cycle's P&L: combined P&L less what was realised before the cycle entered (re-entry). */
export function cyclePnl(state: InstanceState, market: MarketView): number | undefined {
  const pnl = combinedPnl(state, market);
  return pnl === undefined ? undefined : pnl - (state.cycleBasePaise ?? 0);
}

/** Net premium at entry of the open positions: positive for a credit, negative for a debit. */
export function netEntryPremium(state: InstanceState): number {
  return openPositions(state).reduce(
    (sum, p) => sum + (p.side === 'sell' ? 1 : -1) * p.entryPricePaise * p.quantity,
    0,
  );
}

/** Is every price this instance depends on fresh right now? */
export function requiredPricesFresh(state: InstanceState, market: MarketView): boolean {
  if (freshPrice(market, market.spotKey) === undefined) return false;
  return openPositions(state).every((p) => freshPrice(market, p.instrumentKey) !== undefined);
}

/** The values a decision used, for the journal. Stale prices are left out, not guessed. */
export function decisionInputs(state: InstanceState, market: MarketView): DecisionInputs {
  const prices: Record<string, number> = {};
  for (const p of openPositions(state)) {
    const price = freshPrice(market, p.instrumentKey);
    if (price !== undefined) prices[p.instrumentKey] = price;
  }
  return {
    at: market.now,
    spotPaise: freshPrice(market, market.spotKey) ?? null,
    pnlPaise: combinedPnl(state, market) ?? null,
    prices,
  };
}
