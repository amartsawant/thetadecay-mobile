// Compile an instance's rules into wake-up conditions for the shard's trigger index, so a price
// update wakes only the instances it could matter to. A wake-up is only a hint: evaluate() always
// re-checks everything, so a missed or extra wake can delay a decision but never change it.
//
// Spot rules compile to price levels on the spot instrument. Combined P&L (stop loss, max loss,
// profit target) depends on every held leg at once and cannot be one level, so held legs are
// watched on every update. That is cheap: held legs update at most once a second each.
import type { StrategyDefinition } from '@optiq/shared';
import { openPositions } from './market';
import { atmIndex } from './strikes';
import type { InstanceState, MarketView } from './types';

/** Wake when the price is at or above `above`, or at or below `below` (paise). */
export type TriggerLevel = {
  instrumentKey: string;
  ruleId: string;
  above?: number;
  below?: number;
};

export type CompiledTriggers = {
  /** Wake when the instrument's price crosses a level. */
  levels: TriggerLevel[];
  /** Wake on any update of these instruments. */
  watch: string[];
};

export function compileTriggers(
  def: StrategyDefinition,
  state: InstanceState,
  market: Pick<MarketView, 'spotKey' | 'expiries'>,
): CompiledTriggers {
  const held = openPositions(state);
  const levels: TriggerLevel[] = [];
  const watch = new Set(held.map((p) => p.instrumentKey));
  // Entry and time rules need the clock, which the shard's timer wheel provides; spot is
  // watched before entry so a ready instance can be placed at the right strikes.
  if (held.length === 0) watch.add(market.spotKey);

  const strikes = market.expiries[0]?.strikesPaise ?? [];
  for (const rule of def.adjustments.filter((r) => r.enabled)) {
    const t = rule.trigger;
    if (t.kind === 'spot_move' && state.referenceSpotPaise !== null) {
      const ref = state.referenceSpotPaise;
      let above: number | undefined;
      let below: number | undefined;
      if (t.distance.unit === 'bps') {
        const delta = Math.ceil((ref * t.distance.bps) / 10_000);
        above = ref + delta;
        below = ref - delta;
      } else {
        // Spot counts as N strikes away once it passes the midpoint between the (N-1)th and
        // Nth strike; a tie rounds to the lower strike, as atmIndex() does.
        const i = atmIndex(strikes, ref);
        const n = t.distance.steps;
        const upA = strikes[i + n - 1];
        const upB = strikes[i + n];
        const downA = strikes[i - n];
        const downB = strikes[i - n + 1];
        if (upA !== undefined && upB !== undefined) above = Math.floor((upA + upB) / 2) + 1;
        if (downA !== undefined && downB !== undefined) below = Math.floor((downA + downB) / 2);
      }
      levels.push({
        instrumentKey: market.spotKey,
        ruleId: rule.id,
        ...(t.direction !== 'down' && above !== undefined ? { above } : {}),
        ...(t.direction !== 'up' && below !== undefined ? { below } : {}),
      });
    } else if (t.kind === 'spot_near_short_strike' || t.kind === 'net_delta') {
      watch.add(market.spotKey);
    }
    // premium_multiple and combined_pnl read held legs, which are already watched; net delta
    // also moves with spot alone.
  }
  return { levels, watch: [...watch].sort() };
}
