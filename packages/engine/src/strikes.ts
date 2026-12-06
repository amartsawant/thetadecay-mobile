// Turning index-neutral leg specs into real contracts: which expiry, which listed strike.
// Steps are counted in listed strikes, so an uneven strike grid still means "N strikes away".
// Nothing here knows any index: expiries, strikes and lot sizes come from the MarketView.
import {
  istDate,
  optionKey,
  type ExpirySelector,
  type LegSpec,
  type StrikeMethod,
} from '@optiq/shared';
import { optionDelta } from './greeks';
import { freshPrice } from './market';
import type { ExpiryListing, MarketView } from './types';

export type ResolvedLeg = {
  spec: LegSpec;
  expiry: ExpiryListing;
  strikePaise: number;
  otmSteps: number;
  instrumentKey: string;
};

export type ResolveFailure = {
  legId: string;
  reason: 'no_expiry' | 'no_strike' | 'no_price';
};

export function isMonthEnd(expiries: readonly ExpiryListing[], i: number): boolean {
  const next = expiries[i + 1];
  const cur = expiries[i];
  if (!cur) return false;
  return !next || next.date.slice(0, 7) !== cur.date.slice(0, 7);
}

/** An index has weekly contracts when some month lists more than one expiry. */
export function hasWeeklyExpiries(expiries: readonly ExpiryListing[]): boolean {
  return expiries.some((_, i) => !isMonthEnd(expiries, i));
}

/** Calendar days from one IST date ("YYYY-MM-DD") to another. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/**
 * The listing a selector picks. `today` (IST date) is needed only by `monthly_dte`; without it
 * that selector returns the first monthly expiry, which is enough to ask "does this index list
 * monthly contracts at all?".
 */
export function selectExpiry(
  listed: readonly ExpiryListing[],
  selector: ExpirySelector,
  today?: string,
): ExpiryListing | undefined {
  // A carried run passes over an expiry that falls today (see `skipToday`).
  const expiries =
    selector.skipToday && today !== undefined ? listed.filter((e) => e.date > today) : listed;
  switch (selector.kind) {
    case 'nearest_weekly':
      return hasWeeklyExpiries(expiries) ? expiries[0] : undefined;
    case 'next_weekly':
      return hasWeeklyExpiries(expiries) ? expiries[1] : undefined;
    case 'monthly':
      return expiries.find((_, i) => isMonthEnd(expiries, i));
    case 'nth':
      return expiries[selector.n - 1];
    case 'monthly_dte': {
      const monthly = expiries.filter((_, i) => isMonthEnd(expiries, i));
      if (today === undefined) return monthly[0];
      const outside = (e: ExpiryListing): number => {
        const dte = daysBetween(today, e.date);
        return Math.max(0, selector.minDays - dte, dte - selector.maxDays);
      };
      const fits = monthly.find((e) => outside(e) === 0);
      if (fits || selector.ifNoneFits !== 'nearest') return fits;
      // The closest to the window; on a tie, the later expiry (more time, not less).
      let best: ExpiryListing | undefined;
      for (const e of monthly) if (!best || outside(e) <= outside(best)) best = e;
      return best;
    }
  }
}

export type EntryWindow = {
  /** The monthly expiry the leg would use. */
  expiry: string;
  /** First and last IST dates on which that expiry is inside the leg's window. */
  opensOn: string;
  closesOn: string;
};

const addDays = (date: string, days: number): string =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/**
 * For a `monthly_dte` leg that waits, the next listed monthly expiry whose window is still ahead
 * of today: the leg can enter from `expiry - maxDays` to `expiry - minDays`. Undefined for other
 * selectors, or when no listed expiry is far enough out.
 */
export function nextEntryWindow(
  expiries: readonly ExpiryListing[],
  selector: ExpirySelector,
  today: string,
): EntryWindow | undefined {
  if (selector.kind !== 'monthly_dte') return undefined;
  const e = expiries.find(
    (x, i) => isMonthEnd(expiries, i) && daysBetween(today, x.date) > selector.maxDays,
  );
  if (!e) return undefined;
  return {
    expiry: e.date,
    opensOn: addDays(e.date, -selector.maxDays),
    closesOn: addDays(e.date, -selector.minDays),
  };
}

/** Index of the listed strike closest to spot; a tie goes to the lower strike. */
export function atmIndex(strikes: readonly number[], spotPaise: number): number {
  let best = 0;
  strikes.forEach((s, i) => {
    const b = strikes[best] ?? 0;
    if (Math.abs(s - spotPaise) < Math.abs(b - spotPaise)) best = i;
  });
  return best;
}

/** Listed-strike index `steps` out of the money from `from` (higher for calls, lower for puts). */
function stepFrom(from: number, steps: number, type: 'CE' | 'PE'): number {
  return type === 'CE' ? from + steps : from - steps;
}

type PriceContext = { market: MarketView; index: string; expiry: string };

/**
 * The listed strike whose measure (price or |delta|) is closest to `target`, over strikes with
 * a fresh price. A tie goes to the strike further out of the money. Undefined when no listed
 * strike has a fresh price.
 */
function nearestBy(
  strikes: readonly number[],
  type: 'CE' | 'PE',
  target: number,
  measure: (strikePaise: number) => number | undefined,
): number | undefined {
  let best: { i: number; gap: number } | undefined;
  strikes.forEach((k, i) => {
    const m = measure(k);
    if (m === undefined) return;
    const gap = Math.abs(m - target);
    const further = best !== undefined && (type === 'CE' ? i > best.i : i < best.i);
    if (!best || gap < best.gap || (gap === best.gap && further)) best = { i, gap };
  });
  return best?.i;
}

function strikeIndex(
  method: StrikeMethod,
  type: 'CE' | 'PE',
  strikes: readonly number[],
  spotPaise: number,
  resolved: ReadonlyMap<string, ResolvedLeg>,
  ctx: PriceContext,
): number | undefined {
  const atm = atmIndex(strikes, spotPaise);
  const key = (k: number): string => optionKey(ctx.index, ctx.expiry, k, type);
  switch (method.method) {
    case 'target_premium':
      return nearestBy(strikes, type, method.premiumPaise, (k) => freshPrice(ctx.market, key(k)));
    case 'target_delta':
      return nearestBy(strikes, type, method.deltaBps / 10_000, (k) => {
        const d = optionDelta(
          ctx.market,
          { key: key(k), optionType: type, strikePaise: k, expiry: ctx.expiry },
          spotPaise,
        );
        return d === undefined ? undefined : Math.abs(d);
      });
    case 'atm':
      return stepFrom(atm, method.otmSteps, type);
    case 'otm_pct': {
      const shift = Math.round((spotPaise * method.bps) / 10_000);
      return atmIndex(strikes, type === 'CE' ? spotPaise + shift : spotPaise - shift);
    }
    case 'fixed': {
      const i = strikes.indexOf(method.strikePaise);
      return i >= 0 ? i : undefined;
    }
    case 'beyond_leg': {
      const ref = resolved.get(method.legId);
      if (!ref) return undefined;
      return stepFrom(strikes.indexOf(ref.strikePaise), method.steps, type);
    }
  }
}

/** OTM distance in listed strikes of a strike, measured from the ATM strike at this spot. */
export function otmStepsOf(
  strikes: readonly number[],
  strikePaise: number,
  spotPaise: number,
  type: 'CE' | 'PE',
): number {
  const diff = strikes.indexOf(strikePaise) - atmIndex(strikes, spotPaise);
  return type === 'CE' || diff === 0 ? diff : -diff;
}

/** The strike `otmSteps` out of the money at this spot, if the index lists it. */
export function strikeAtSteps(
  strikes: readonly number[],
  spotPaise: number,
  otmSteps: number,
  type: 'CE' | 'PE',
): number | undefined {
  return strikes[stepFrom(atmIndex(strikes, spotPaise), otmSteps, type)];
}

/** Resolve every leg in order (a hedge may sit beyond an earlier leg). */
export function resolveLegs(
  legs: readonly LegSpec[],
  market: MarketView,
  index: string,
  spotPaise: number,
): { ok: true; legs: ResolvedLeg[] } | { ok: false; failure: ResolveFailure } {
  const done = new Map<string, ResolvedLeg>();
  const today = istDate(market.now);
  for (const spec of legs) {
    const expiry = selectExpiry(market.expiries, spec.expiry, today);
    if (!expiry) return { ok: false, failure: { legId: spec.id, reason: 'no_expiry' } };
    const i = strikeIndex(spec.strike, spec.optionType, expiry.strikesPaise, spotPaise, done, {
      market,
      index,
      expiry: expiry.date,
    });
    const strikePaise = i === undefined ? undefined : expiry.strikesPaise[i];
    if (strikePaise === undefined) {
      const byPrice =
        spec.strike.method === 'target_delta' || spec.strike.method === 'target_premium';
      return { ok: false, failure: { legId: spec.id, reason: byPrice ? 'no_price' : 'no_strike' } };
    }
    done.set(spec.id, {
      spec,
      expiry,
      strikePaise,
      otmSteps: otmStepsOf(expiry.strikesPaise, strikePaise, spotPaise, spec.optionType),
      instrumentKey: optionKey(index, expiry.date, strikePaise, spec.optionType),
    });
  }
  return { ok: true, legs: [...done.values()] };
}
