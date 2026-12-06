// Black-Scholes for European index options: price, Greeks and implied volatility. Our own model,
// used only where the data provider sends no IV or Greeks (and in end-of-day backtests), and
// always labelled as an estimate with its method (owner decision, 29 Nov 2026). Dividends are
// taken as zero; the interest rate is a flat figure from config.
//
// Plain numbers in rupees (not paise) and years, because the model is continuous. Callers
// convert at the edges. Greeks are per unit of the underlying: delta per point, gamma per
// point per point, theta in rupees per calendar day, vega in rupees per 1 point of IV.
import { normCdf, normPdf } from './normal';

export type OptionKind = 'CE' | 'PE';

export type BsInput = {
  kind: OptionKind;
  /** Index level, rupees. */
  spot: number;
  /** Strike, rupees. */
  strike: number;
  /** Time to expiry in years (calendar days / 365). */
  years: number;
  /** Annual volatility as a fraction (0.12 = 12%). */
  vol: number;
  /** Annual risk-free rate as a fraction, continuously compounded. */
  rate: number;
};

export type BsGreeks = { delta: number; gamma: number; theta: number; vega: number };

/** Below this much time (about 5 minutes) an option is valued at its intrinsic value. */
const MIN_YEARS = 1e-5;

function intrinsic(kind: OptionKind, spot: number, strike: number): number {
  return Math.max(0, kind === 'CE' ? spot - strike : strike - spot);
}

function d1d2(i: BsInput): { d1: number; d2: number; sd: number } {
  const sd = i.vol * Math.sqrt(i.years);
  const d1 = (Math.log(i.spot / i.strike) + (i.rate + (i.vol * i.vol) / 2) * i.years) / sd;
  return { d1, d2: d1 - sd, sd };
}

function degenerate(i: BsInput): boolean {
  return i.years < MIN_YEARS || i.vol <= 0 || i.spot <= 0 || i.strike <= 0;
}

export function bsPrice(i: BsInput): number {
  if (degenerate(i)) return intrinsic(i.kind, i.spot, i.strike);
  const { d1, d2 } = d1d2(i);
  const df = Math.exp(-i.rate * i.years);
  return i.kind === 'CE'
    ? i.spot * normCdf(d1) - i.strike * df * normCdf(d2)
    : i.strike * df * normCdf(-d2) - i.spot * normCdf(-d1);
}

export function bsGreeks(i: BsInput): BsGreeks {
  if (degenerate(i)) {
    const itm = i.kind === 'CE' ? i.spot > i.strike : i.spot < i.strike;
    return { delta: itm ? (i.kind === 'CE' ? 1 : -1) : 0, gamma: 0, theta: 0, vega: 0 };
  }
  const { d1, d2, sd } = d1d2(i);
  const df = Math.exp(-i.rate * i.years);
  const pdf = normPdf(d1);
  const common = (-i.spot * pdf * i.vol) / (2 * Math.sqrt(i.years));
  const thetaYear =
    i.kind === 'CE'
      ? common - i.rate * i.strike * df * normCdf(d2)
      : common + i.rate * i.strike * df * normCdf(-d2);
  return {
    delta: i.kind === 'CE' ? normCdf(d1) : normCdf(d1) - 1,
    gamma: pdf / (i.spot * sd),
    theta: thetaYear / 365,
    vega: (i.spot * pdf * Math.sqrt(i.years)) / 100,
  };
}

/**
 * The volatility at which the model price equals `price`, by bisection between 0.1% and 500%.
 * Null when no volatility fits: the price is at or below the option's discounted intrinsic
 * value, above its ceiling, or the option is at expiry.
 */
export function impliedVol(price: number, i: Omit<BsInput, 'vol'>): number | null {
  if (i.years < MIN_YEARS || price <= 0 || i.spot <= 0 || i.strike <= 0) return null;
  let lo = 0.001;
  let hi = 5;
  const at = (vol: number): number => bsPrice({ ...i, vol });
  if (price <= at(lo) || price >= at(hi)) return null;
  for (let n = 0; n < 100 && hi - lo > 1e-7; n++) {
    const mid = (lo + hi) / 2;
    if (at(mid) < price) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** Years from `nowMs` to 15:30 IST on an expiry date (YYYY-MM-DD), never negative. */
export function yearsToExpiry(expiry: string, nowMs: number): number {
  const close = Date.parse(`${expiry}T15:30:00+05:30`);
  return Math.max(0, (close - nowMs) / (365 * 24 * 60 * 60 * 1000));
}
