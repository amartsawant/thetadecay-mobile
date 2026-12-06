// The payoff-at-expiry SHAPE of a strategy, for the small picture beside it in a list. It is
// an illustration, never a quote: the strikes are placed by the strategy's own rules around a
// made-up index level (24,000, strikes 50 apart) and priced with our Black-Scholes model at one
// fixed volatility, so the picture has the right shape but carries no numbers. The real payoff,
// with today's strikes and prices, is on the start screen.
import { bsGreeks, bsPrice, type PayoffLeg } from '../pricing';
import type { LegSpec, StrategyDefinition } from './definition';

const SPOT = 24_000;
const STEP = 50;
const VOL = 0.14;
const GRID = Array.from({ length: 241 }, (_, i) => SPOT + (i - 120) * STEP);

/** Calendar days to expiry the picture assumes: the entry window's middle, or the selector's. */
function daysToExpiry(def: StrategyDefinition, leg: LegSpec): number {
  const days = def.entry.days;
  if (days?.kind === 'days_to_expiry') return Math.max(0.3, (days.min + days.max) / 2);
  switch (leg.expiry.kind) {
    case 'nearest_weekly':
      return 4;
    case 'next_weekly':
      return 11;
    case 'monthly':
      return 25;
    case 'nth':
      return 4 + 7 * (leg.expiry.n - 1);
    case 'monthly_dte':
      return (leg.expiry.minDays + leg.expiry.maxDays) / 2;
  }
}

function nearest(target: number, score: (k: number) => number): number {
  let best = SPOT;
  for (const k of GRID) if (Math.abs(score(k) - target) < Math.abs(score(best) - target)) best = k;
  return best;
}

function strikeFor(leg: LegSpec, placed: Map<string, number>, years: number): number | null {
  const away = leg.optionType === 'CE' ? 1 : -1;
  const s = leg.strike;
  const input = (strike: number) => ({
    kind: leg.optionType,
    spot: SPOT,
    strike,
    years,
    vol: VOL,
    rate: 0,
  });
  switch (s.method) {
    case 'atm':
      return SPOT + away * s.otmSteps * STEP;
    case 'otm_pct':
      return nearest(SPOT * (1 + (away * s.bps) / 10_000), (k) => k);
    case 'beyond_leg': {
      const ref = placed.get(s.legId);
      return ref === undefined ? null : ref + away * s.steps * STEP;
    }
    case 'target_delta':
      return nearest(s.deltaBps / 10_000, (k) => Math.abs(bsGreeks(input(k)).delta));
    case 'target_premium':
      return nearest(s.premiumPaise / 100, (k) => bsPrice(input(k)));
    case 'fixed':
      // A fixed strike only means something on a real index; the picture cannot place it.
      return null;
  }
}

/** Illustrative payoff legs (in paise) and the made-up spot, or null when it cannot be drawn. */
export function strategyShape(
  def: StrategyDefinition,
): { legs: PayoffLeg[]; spotPaise: number } | null {
  const placed = new Map<string, number>();
  const legs: PayoffLeg[] = [];
  for (const leg of def.legs) {
    const years = daysToExpiry(def, leg) / 365;
    const strike = strikeFor(leg, placed, years);
    if (strike === null || strike <= 0) return null;
    placed.set(leg.id, strike);
    const price = bsPrice({ kind: leg.optionType, spot: SPOT, strike, years, vol: VOL, rate: 0 });
    legs.push({
      side: leg.side,
      optionType: leg.optionType,
      strikePaise: strike * 100,
      quantity: leg.lots,
      entryPricePaise: Math.round(price * 100),
    });
  }
  return { legs, spotPaise: SPOT * 100 };
}
