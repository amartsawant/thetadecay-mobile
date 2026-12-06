// Is a rule's trigger condition true right now? Pure reads of state and fresh prices only.
// Firing on a condition (not on every tick while it holds) is handled by the caller's latch.
import { istTime, type TriggerSpec } from '@optiq/shared';
import { cyclePnl, freshPrice, openPositions } from './market';
import { optionDelta } from './greeks';
import { atmIndex } from './strikes';
import type { InstanceState, MarketView, Position } from './types';

export type TriggerCheck = { met: boolean; reason: string };

function nearestStrikes(market: MarketView): readonly number[] {
  return market.expiries[0]?.strikesPaise ?? [];
}

/** The newest open position opened for a leg id (a rolled leg has a later generation). */
export function currentPosition(state: InstanceState, legId: string): Position | undefined {
  return openPositions(state)
    .filter((p) => p.legId === legId)
    .at(-1);
}

function rupees(paise: number): string {
  return `₹${(paise / 100).toFixed(2)}`;
}

export function checkTrigger(
  trigger: TriggerSpec,
  state: InstanceState,
  market: MarketView,
): TriggerCheck {
  const spot = freshPrice(market, market.spotKey);
  switch (trigger.kind) {
    case 'spot_move': {
      const ref = state.referenceSpotPaise;
      if (spot === undefined || ref === null) return { met: false, reason: 'no spot' };
      let moved: number;
      let enough: boolean;
      if (trigger.distance.unit === 'steps') {
        const strikes = nearestStrikes(market);
        moved = atmIndex(strikes, spot) - atmIndex(strikes, ref);
        enough = Math.abs(moved) >= trigger.distance.steps;
      } else {
        moved = spot - ref;
        enough = Math.abs(moved) * 10_000 >= trigger.distance.bps * ref;
      }
      const dirOk =
        trigger.direction === 'either' || (trigger.direction === 'up' ? moved > 0 : moved < 0);
      return {
        met: enough && dirOk,
        reason: `Spot ${rupees(spot)} moved from ${rupees(ref)}`,
      };
    }
    case 'spot_near_short_strike': {
      if (spot === undefined) return { met: false, reason: 'no spot' };
      for (const p of openPositions(state).filter((x) => x.side === 'sell')) {
        const strikes = market.expiries.find((e) => e.date === p.expiry)?.strikesPaise;
        if (!strikes) continue;
        const away = Math.abs(atmIndex(strikes, spot) - strikes.indexOf(p.strikePaise));
        if (away <= trigger.steps) {
          return {
            met: true,
            reason: `Spot ${rupees(spot)} is within ${trigger.steps} strikes of sold ${p.legId} at ${rupees(p.strikePaise)}`,
          };
        }
      }
      return { met: false, reason: 'no sold strike nearby' };
    }
    case 'premium_multiple': {
      const p = currentPosition(state, trigger.legId);
      const price = p ? freshPrice(market, p.instrumentKey) : undefined;
      if (!p || price === undefined) return { met: false, reason: 'no price' };
      const scaled = price * 100;
      const target = p.entryPricePaise * trigger.multiplePct;
      const met = trigger.multiplePct >= 100 ? scaled >= target : scaled <= target;
      return {
        met,
        reason: `${p.legId} premium ${rupees(price)} against entry ${rupees(p.entryPricePaise)}`,
      };
    }
    case 'combined_pnl': {
      const pnl = cyclePnl(state, market);
      if (pnl === undefined) return { met: false, reason: 'no price' };
      const met = trigger.when === 'loss_at_least' ? pnl <= -trigger.paise : pnl >= trigger.paise;
      return { met, reason: `Combined P&L ${rupees(pnl)} before charges` };
    }
    case 'time_of_day': {
      const now = istTime(market.now);
      return { met: now >= trigger.time, reason: `Time ${now} IST` };
    }
    case 'net_delta': {
      if (spot === undefined) return { met: false, reason: 'no spot' };
      const held = openPositions(state);
      let net = 0;
      for (const p of held) {
        const d = optionDelta(market, { ...p, key: p.instrumentKey }, spot);
        if (d === undefined) return { met: false, reason: 'no price' };
        net += (p.side === 'buy' ? 1 : -1) * p.lots * d;
      }
      const perSet = net / (state.config.lotMultiplier ?? 1);
      const limit = trigger.deltaBps / 10_000;
      const met =
        held.length > 0 &&
        ((trigger.direction !== 'down' && perSet >= limit) ||
          (trigger.direction !== 'up' && perSet <= -limit));
      return { met, reason: `Net delta ${perSet.toFixed(2)} per lot set` };
    }
  }
}
