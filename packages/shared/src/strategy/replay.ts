// The figures behind the rule replay: the position before a rule fires and the one it leaves,
// compared at expiry. Pure arithmetic on the legs and prices the what-if gives; the prices a
// rule trades at are model estimates, so every "after" figure inherits that. Before charges.
import type { WhatIf } from '../api/what-if';
import { payoffAt, payoffStats, type PayoffLeg } from '../pricing/payoff';

export type DrawnWhatIf = Extract<WhatIf, { drawn: true }>;

/** Whether the loss keeps growing past the strikes on each side (net sold options there). */
export type Uncapped = { above: boolean; below: boolean };

export type SideFigures = {
  /** Most the position can make at expiry; null when it has no ceiling. */
  maxProfitPaise: number | null;
  /** Worst loss at expiry inside the strikes (negative); null when it has no floor. */
  maxLossPaise: number | null;
  uncapped: Uncapped;
  breakEvensPaise: number[];
  /** P&L at expiry if the index ends where the rule fired. */
  atFirePaise: number;
};

export type ReplayFigures = {
  before: SideFigures;
  after: SideFigures;
  /** Cash from the rule's orders: sales in, purchases out. Positive is a net credit. */
  netCashPaise: number;
  /** P&L locked in on the legs the rule closes. */
  bookedPaise: number;
  /**
   * The trade-off check: the old break-even on the side away from the move, and P&L at expiry
   * there before and after. Null when the move has no direction or there is no such level.
   */
  reverse: { levelPaise: number; beforePaise: number; afterPaise: number } | null;
};

function net(legs: readonly PayoffLeg[], type: 'CE' | 'PE'): number {
  return legs
    .filter((l) => l.optionType === type)
    .reduce((s, l) => s + (l.side === 'sell' ? l.quantity : -l.quantity), 0);
}

function side(legs: readonly PayoffLeg[], offset: number, firePaise: number): SideFigures {
  const stats = payoffStats(legs, offset);
  return {
    maxProfitPaise: stats?.maxProfitPaise ?? (legs.length ? null : offset),
    maxLossPaise: stats?.maxLossPaise ?? (legs.length ? null : offset),
    // Net sold calls lose without limit as the index rises; net sold puts lose all the way
    // down, which traders treat the same way.
    uncapped: { above: net(legs, 'CE') > 0, below: net(legs, 'PE') > 0 },
    breakEvensPaise: stats?.breakEvensPaise ?? [],
    atFirePaise: payoffAt(legs, firePaise) + offset,
  };
}

export function replayFigures(start: readonly PayoffLeg[], w: DrawnWhatIf): ReplayFigures {
  const at = w.triggerSpotPaise;
  const before = side(start, 0, at);
  const after = side(w.legs, w.realisedPaise, at);
  const netCash = w.changes.reduce(
    (s, c) => s + (c.side === 'sell' ? 1 : -1) * c.pricePaise * c.quantity,
    0,
  );
  // The nearest old break-even on the far side from where the index went.
  const below = before.breakEvensPaise.filter((b) => b < at);
  const above = before.breakEvensPaise.filter((b) => b > at);
  const away =
    w.direction === 'up' ? below[0] : w.direction === 'down' ? above[above.length - 1] : undefined;
  const reverse =
    away === undefined
      ? null
      : {
          levelPaise: away,
          beforePaise: payoffAt(start, away),
          afterPaise: payoffAt(w.legs, away) + w.realisedPaise,
        };
  return { before, after, netCashPaise: netCash, bookedPaise: w.realisedPaise, reverse };
}
