// Profit or loss at expiry for a set of option legs, across a range of index levels. Pure and
// in paise. It shows the shape of the position at expiry only (no time value), before charges.
export type PayoffLeg = {
  side: 'buy' | 'sell';
  optionType: 'CE' | 'PE';
  strikePaise: number;
  quantity: number;
  entryPricePaise: number;
};

export type PayoffPoint = { spotPaise: number; pnlPaise: number };

export function payoffAt(legs: readonly PayoffLeg[], spotPaise: number): number {
  return legs.reduce((sum, l) => {
    const intrinsic = Math.max(
      0,
      l.optionType === 'CE' ? spotPaise - l.strikePaise : l.strikePaise - spotPaise,
    );
    const perUnit = intrinsic - l.entryPricePaise;
    return sum + (l.side === 'buy' ? perUnit : -perUnit) * l.quantity;
  }, 0);
}

/** Rupees of P&L per paisa of index move above the highest strike (calls only matter there). */
function slopeAbove(legs: readonly PayoffLeg[]): number {
  return legs
    .filter((l) => l.optionType === 'CE')
    .reduce((s, l) => s + (l.side === 'buy' ? l.quantity : -l.quantity), 0);
}

function strikes(legs: readonly PayoffLeg[]): number[] {
  return [...new Set(legs.map((l) => l.strikePaise))].sort((a, b) => a - b);
}

export type PayoffStats = {
  /** Null when the profit has no ceiling (bought calls with nothing sold above them). */
  maxProfitPaise: number | null;
  /** Null when the loss has no floor (sold calls with nothing bought above them). */
  maxLossPaise: number | null;
  /** Index levels where the P&L at expiry crosses zero, lowest first. */
  breakEvensPaise: number[];
};

/**
 * Exact figures for the piecewise-straight payoff: it only bends at strikes, so checking the
 * strikes, an index level of zero and the slope above the top strike is enough. The offset is
 * P&L already locked in (an adjustment's closed legs), added at every level.
 */
export function payoffStats(legs: readonly PayoffLeg[], offsetPaise = 0): PayoffStats | null {
  if (legs.length === 0) return null;
  const ks = strikes(legs);
  const top = ks[ks.length - 1] ?? 0;
  const slope = slopeAbove(legs);
  // One more point past the top strike, on the final straight part.
  const far = top + Math.max(top, 1);
  const xs = [0, ...ks.filter((k) => k > 0), far];
  const pts = xs.map((x) => ({ x, y: payoffAt(legs, x) + offsetPaise }));
  const inner = pts.slice(0, -1).map((p) => p.y);
  const breakEvens: number[] = [];
  for (let n = 1; n < pts.length; n++) {
    const a = pts[n - 1];
    const b = pts[n];
    if (!a || !b) continue;
    if (b.y === 0 && n < pts.length - 1) breakEvens.push(b.x);
    else if ((a.y < 0 && b.y > 0) || (a.y > 0 && b.y < 0)) {
      breakEvens.push(Math.round(a.x + ((0 - a.y) * (b.x - a.x)) / (b.y - a.y)));
    }
  }
  // Past the far point the line keeps going: a crossing there is still a break-even.
  const last = pts[pts.length - 1];
  if (last && slope !== 0 && Math.sign(last.y) === -Math.sign(slope) && last.y !== 0) {
    breakEvens.push(Math.round(last.x - last.y / slope));
  }
  return {
    maxProfitPaise: slope > 0 ? null : Math.max(...inner),
    maxLossPaise: slope < 0 ? null : Math.min(...inner),
    breakEvensPaise: [...new Set(breakEvens)].sort((a, b) => a - b),
  };
}

/**
 * Points across a range that shows the whole shape: every strike, spot and break-even, with
 * room on both sides. The strikes are included exactly, so the corners are sharp.
 */
export function payoffCurve(
  legs: readonly PayoffLeg[],
  spotPaise: number,
  points = 121,
): PayoffPoint[] {
  if (legs.length === 0) return [];
  const marks = [...strikes(legs), spotPaise, ...(payoffStats(legs)?.breakEvensPaise ?? [])];
  const lo0 = Math.min(...marks);
  const hi0 = Math.max(...marks);
  const pad = Math.max((hi0 - lo0) * 0.35, spotPaise * 0.02);
  const lo = Math.max(0, lo0 - pad);
  const hi = hi0 + pad;
  const xs = new Set<number>(strikes(legs).filter((k) => k > lo && k < hi));
  for (let i = 0; i < points; i++) xs.add(Math.round(lo + ((hi - lo) * i) / (points - 1)));
  return [...xs].sort((a, b) => a - b).map((s) => ({ spotPaise: s, pnlPaise: payoffAt(legs, s) }));
}
