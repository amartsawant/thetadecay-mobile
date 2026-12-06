// Delta for strike selection and the net-delta trigger. The data provider's delta when the quote
// carries one; otherwise a Black-Scholes estimate from the option's own price (IV solved from
// it), with the rate from @optiq/config. The same code runs live and in backtests, where
// end-of-day closes have no provider Greeks, so the estimate is what backtests use.
import { pricingRate } from '@optiq/config';
import { bsGreeks, impliedVol, yearsToExpiry } from '@optiq/shared';
import { freshPrice } from './market';
import type { MarketView } from './types';

export type OptionRef = {
  key: string;
  optionType: 'CE' | 'PE';
  strikePaise: number;
  expiry: string;
};

/** Delta per unit (calls 0 to 1, puts -1 to 0), or undefined without a fresh price. */
export function optionDelta(
  market: MarketView,
  option: OptionRef,
  spotPaise: number,
): number | undefined {
  const price = freshPrice(market, option.key);
  if (price === undefined) return undefined;
  const sent = market.quotes[option.key]?.delta;
  if (sent !== undefined) return sent;
  const base = {
    kind: option.optionType,
    spot: spotPaise / 100,
    strike: option.strikePaise / 100,
    years: yearsToExpiry(option.expiry, market.now),
    rate: pricingRate(),
  };
  const vol = impliedVol(price / 100, base);
  if (vol === null) return undefined;
  return bsGreeks({ ...base, vol }).delta;
}
