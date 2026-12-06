// What the pricing model adds to a set of option legs: each leg's IV and Greeks (the data
// provider's where it sends them, otherwise our Black-Scholes estimate from the leg's price),
// the position's net Greeks, today's P&L curve, a one standard deviation range by expiry and an
// estimated chance of profit at expiry. Every result says which source it used, so the screen
// can label estimates with their method. Pure: time, prices and the rate are inputs.
import { bsGreeks, bsPrice, impliedVol, yearsToExpiry, type BsGreeks } from './black-scholes';
import { normCdf } from './normal';
import { payoffAt, payoffStats, type PayoffLeg } from './payoff';

export type PricingSource = 'provider' | 'estimate';

/** A leg with what the feed knows about it now. */
export type ModelLegInput = PayoffLeg & {
  expiry: string;
  /** Latest price, paise. Used to estimate IV when the provider sends none. */
  pricePaise: number | null;
  /** Provider IV in percent (12.5 = 12.5%), when sent. */
  providerIvPct: number | null;
  /** Provider Greeks per unit, when sent. */
  providerGreeks: BsGreeks | null;
};

export type LegModel = {
  /** Annual IV in percent; null when it could not be found. */
  ivPct: number | null;
  /** Per unit of the underlying; null when no IV is known. */
  greeks: BsGreeks | null;
  source: PricingSource;
};

/** IV and Greeks for one leg: the provider's first, else Black-Scholes from the price. */
export function legModel(
  leg: ModelLegInput,
  spotPaise: number,
  nowMs: number,
  rate: number,
): LegModel {
  const base = {
    kind: leg.optionType,
    spot: spotPaise / 100,
    strike: leg.strikePaise / 100,
    years: yearsToExpiry(leg.expiry, nowMs),
    rate,
  };
  if (leg.providerIvPct !== null && leg.providerIvPct > 0 && leg.providerGreeks) {
    return { ivPct: leg.providerIvPct, greeks: leg.providerGreeks, source: 'provider' };
  }
  const vol =
    leg.providerIvPct !== null && leg.providerIvPct > 0
      ? leg.providerIvPct / 100
      : leg.pricePaise !== null
        ? impliedVol(leg.pricePaise / 100, base)
        : null;
  if (vol === null) return { ivPct: null, greeks: null, source: 'estimate' };
  return { ivPct: vol * 100, greeks: bsGreeks({ ...base, vol }), source: 'estimate' };
}

const sign = (l: PayoffLeg): number => (l.side === 'buy' ? 1 : -1);

/** The position's Greeks: each leg's per-unit Greeks times its signed quantity. */
export function netGreeks(
  legs: readonly PayoffLeg[],
  models: readonly LegModel[],
): BsGreeks | null {
  const out = { delta: 0, gamma: 0, theta: 0, vega: 0 };
  for (const [n, l] of legs.entries()) {
    const g = models[n]?.greeks;
    if (!g) return null;
    const q = sign(l) * l.quantity;
    out.delta += g.delta * q;
    out.gamma += g.gamma * q;
    out.theta += g.theta * q;
    out.vega += g.vega * q;
  }
  return out;
}

/**
 * P&L in paise if the index were at `spotPaise` at `nowMs`, each leg valued by Black-Scholes at
 * its own IV (held fixed). Null when any leg has no IV.
 */
export function pnlToday(
  legs: readonly (PayoffLeg & { expiry: string })[],
  ivPct: readonly (number | null)[],
  spotPaise: number,
  nowMs: number,
  rate: number,
): number | null {
  let total = 0;
  for (const [n, l] of legs.entries()) {
    const iv = ivPct[n];
    if (iv === null || iv === undefined) return null;
    const value = bsPrice({
      kind: l.optionType,
      spot: spotPaise / 100,
      strike: l.strikePaise / 100,
      years: yearsToExpiry(l.expiry, nowMs),
      vol: iv / 100,
      rate,
    });
    total += sign(l) * (value * 100 - l.entryPricePaise) * l.quantity;
  }
  return Math.round(total);
}

/** The IV of the leg whose strike is nearest the index: the volatility for ranges and odds. */
export function referenceIvPct(
  legs: readonly PayoffLeg[],
  models: readonly LegModel[],
  spotPaise: number,
): number | null {
  let best: { gap: number; iv: number } | null = null;
  for (const [n, l] of legs.entries()) {
    const iv = models[n]?.ivPct;
    if (iv === null || iv === undefined) continue;
    const gap = Math.abs(l.strikePaise - spotPaise);
    if (!best || gap < best.gap) best = { gap, iv };
  }
  return best?.iv ?? null;
}

/** Index levels one standard deviation either side of spot by expiry (lognormal). */
export function oneSdRange(
  spotPaise: number,
  ivPct: number,
  years: number,
): { lowPaise: number; highPaise: number } {
  const sd = (ivPct / 100) * Math.sqrt(years);
  return {
    lowPaise: Math.round(spotPaise * Math.exp(-sd)),
    highPaise: Math.round(spotPaise * Math.exp(sd)),
  };
}

/**
 * Estimated chance that the position makes money at expiry, before charges, under a lognormal
 * index with the given IV and the risk-free drift. An estimate from a model, not a forecast.
 * Null when the legs do not share one expiry or the inputs are unusable.
 */
export function chanceOfProfit(
  legs: readonly (PayoffLeg & { expiry: string })[],
  spotPaise: number,
  ivPct: number,
  nowMs: number,
  rate: number,
): number | null {
  const expiries = new Set(legs.map((l) => l.expiry));
  const [expiry] = [...expiries];
  if (expiries.size !== 1 || !expiry || spotPaise <= 0 || ivPct <= 0) return null;
  const years = yearsToExpiry(expiry, nowMs);
  if (years <= 0) return null;
  const sd = (ivPct / 100) * Math.sqrt(years);
  // P(S_T > level)
  const above = (level: number): number =>
    level <= 0
      ? 1
      : normCdf((Math.log(spotPaise / level) + (rate - (ivPct / 100) ** 2 / 2) * years) / sd);
  const edges = [0, ...(payoffStats(legs)?.breakEvensPaise ?? [])];
  let p = 0;
  for (const [n, lo] of edges.entries()) {
    const hi = edges[n + 1];
    const probe = hi === undefined ? lo + Math.max(lo, spotPaise) : (lo + hi) / 2;
    if (payoffAt(legs, probe) > 0) p += above(lo) - (hi === undefined ? 0 : above(hi));
  }
  return Math.min(1, Math.max(0, p));
}
