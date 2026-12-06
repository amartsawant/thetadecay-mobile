// The Black-Scholes fallback (owner decision, 29 Nov 2026): the data provider's IV and Greeks
// are used where it sends them; this model fills in otherwise and in end-of-day backtests, and
// is always labelled as an estimate with its method. One flat rate set by the owner, dividends
// taken as zero. The rate is 6.5%, set by amar on 29 Nov 2026.
export const PRICING_MODEL = {
  status: 'approved',
  version: 'bs-v1',
  /** Annual risk-free rate in basis points (650 = 6.5%), continuously compounded. */
  rateBps: 650,
  /** Dividends are taken as zero (owner decision). */
  dividendBps: 0,
} as const;

/** The rate as a fraction, for the model. */
export const pricingRate = (): number => PRICING_MODEL.rateBps / 10_000;
