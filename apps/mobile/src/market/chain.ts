// The option chain for one expiry: strikes around the index price with each side's last price,
// whether that price is fresh, and Black-Scholes IV and delta worked out on the phone (the same
// shared code the engine uses). A stale or missing price gets no greeks: nothing is guessed.
import type { OptionContract } from '@optiq/adapters';
import { MARKET_DATA, pricingRate } from '@optiq/config';
import { bsGreeks, impliedVol, yearsToExpiry, type BsGreeks } from '@optiq/shared';
import type { LiveQuote } from './feed';

export type ChainSide = {
  key: string;
  pricePaise: number | null;
  fresh: boolean;
  ivPct: number | null;
  greeks: BsGreeks | null;
};

export type ChainRow = {
  strikePaise: number;
  atm: boolean;
  ce: ChainSide | null;
  pe: ChainSide | null;
};

export type OptionChain = {
  expiry: string;
  spotPaise: number;
  lotSize: number | null;
  rows: ChainRow[];
};

/** Upcoming expiries in the list, nearest first. */
export function upcomingExpiries(contracts: readonly OptionContract[], today: string): string[] {
  return [...new Set(contracts.map((c) => c.expiry))].filter((e) => e >= today).sort();
}

/** Is a price fresh by exchange time? Options may go longer between trades than the index. */
export function isFresh(q: LiveQuote | undefined, now: number, limitMs: number): boolean {
  if (!q) return false;
  return now - q.exchangeTs <= limitMs && q.exchangeTs <= now + MARKET_DATA.freshnessLimitMs;
}

function side(
  contract: OptionContract | undefined,
  quote: LiveQuote | undefined,
  spotPaise: number,
  now: number,
): ChainSide | null {
  if (!contract) return null;
  const fresh = isFresh(quote, now, MARKET_DATA.legFreshnessLimitMs);
  const out: ChainSide = {
    key: contract.key,
    pricePaise: quote?.pricePaise ?? null,
    fresh,
    ivPct: null,
    greeks: null,
  };
  if (!fresh || !quote || spotPaise <= 0) return out;
  const base = {
    kind: contract.optionType,
    spot: spotPaise / 100,
    strike: contract.strikePaise / 100,
    years: yearsToExpiry(contract.expiry, now),
    rate: pricingRate(),
  };
  const vol = impliedVol(quote.pricePaise / 100, base);
  if (vol === null) return out;
  return { ...out, ivPct: vol * 100, greeks: bsGreeks({ ...base, vol }) };
}

/** The keys a chain of `width` strikes either side of the money needs, for the live feed. */
export function chainKeys(
  contracts: readonly OptionContract[],
  expiry: string,
  spotPaise: number,
  width: number = MARKET_DATA.shownStrikes,
): string[] {
  return pickStrikes(contracts, expiry, spotPaise, width).flatMap((s) =>
    contracts.filter((c) => c.expiry === expiry && c.strikePaise === s).map((c) => c.key),
  );
}

function pickStrikes(
  contracts: readonly OptionContract[],
  expiry: string,
  spotPaise: number,
  width: number,
): number[] {
  const strikes = [
    ...new Set(contracts.filter((c) => c.expiry === expiry).map((c) => c.strikePaise)),
  ].sort((a, b) => a - b);
  if (strikes.length === 0) return [];
  let atm = 0;
  strikes.forEach((s, i) => {
    if (Math.abs(s - spotPaise) < Math.abs((strikes[atm] ?? 0) - spotPaise)) atm = i;
  });
  return strikes.slice(Math.max(0, atm - width), atm + width + 1);
}

export function buildChain(input: {
  contracts: readonly OptionContract[];
  expiry: string;
  spotPaise: number;
  quotes: ReadonlyMap<string, LiveQuote>;
  now: number;
  width?: number;
}): OptionChain {
  const { contracts, expiry, spotPaise, quotes, now } = input;
  const strikes = pickStrikes(
    contracts,
    expiry,
    spotPaise,
    input.width ?? MARKET_DATA.shownStrikes,
  );
  const ofExpiry = contracts.filter((c) => c.expiry === expiry);
  const find = (s: number, t: 'CE' | 'PE') =>
    ofExpiry.find((c) => c.strikePaise === s && c.optionType === t);
  const atmStrike = strikes.reduce(
    (best, s) => (Math.abs(s - spotPaise) < Math.abs(best - spotPaise) ? s : best),
    strikes[0] ?? 0,
  );
  return {
    expiry,
    spotPaise,
    lotSize: ofExpiry[0]?.lotSize ?? null,
    rows: strikes.map((s) => {
      const ce = find(s, 'CE');
      const pe = find(s, 'PE');
      return {
        strikePaise: s,
        atm: s === atmStrike,
        ce: side(ce, ce ? quotes.get(ce.key) : undefined, spotPaise, now),
        pe: side(pe, pe ? quotes.get(pe.key) : undefined, spotPaise, now),
      };
    }),
  };
}
