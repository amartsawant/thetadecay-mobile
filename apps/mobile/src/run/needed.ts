// The instruments the runner follows as 1-minute candles: each run's index, its open and
// in-flight legs, and the strikes around the money on the expiries its legs pick today, so an
// entry or a roll has a fresh price. Ported from the web app's shard (needed.ts) with a much
// narrower band, because each followed instrument costs one candle request a minute.
import { atmIndex, selectExpiry, TERMINAL, type MarketView } from '@optiq/engine';
import { istDate, optionKey, spotKey } from '@optiq/shared';
import type { LoadedRun } from './store';

/**
 * Strikes either side of the money followed on each needed expiry. A starting value, to review
 * with amar: a strike outside it has no fresh price, so the engine alerts instead of acting.
 */
export const PHONE_NEEDED_STRIKES = 3;

export function neededKeys(
  runs: readonly LoadedRun[],
  view: (index: string) => MarketView,
  listed: (key: string) => boolean,
  now: number,
  width: number = PHONE_NEEDED_STRIKES,
): string[] {
  const keys = new Set<string>();
  const today = istDate(now);
  for (const run of runs) {
    if (TERMINAL.includes(run.state.status)) continue;
    keys.add(spotKey(run.index));
    for (const p of run.state.positions) if (p.open) keys.add(p.instrumentKey);
    for (const l of run.state.inFlight?.legs ?? []) keys.add(l.order.instrumentKey);
    const market = view(run.index);
    const spot = market.quotes[market.spotKey]?.pricePaise;
    if (spot === undefined) continue;
    const dates = new Set<string>(run.state.positions.filter((p) => p.open).map((p) => p.expiry));
    for (const leg of run.def.legs) {
      const e = selectExpiry(market.expiries, leg.expiry, today);
      if (e) dates.add(e.date);
    }
    for (const date of dates) {
      const strikes = market.expiries.find((e) => e.date === date)?.strikesPaise ?? [];
      if (!strikes.length) continue;
      const at = atmIndex(strikes, spot);
      for (const strike of strikes.slice(Math.max(0, at - width), at + width + 1)) {
        for (const type of ['CE', 'PE'] as const) {
          const key = optionKey(run.index, date, strike, type);
          if (listed(key)) keys.add(key);
        }
      }
    }
  }
  return [...keys].sort();
}
