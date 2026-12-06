// Margin in use for an instance's open positions (internal approximation, decision register
// row 7; rate is a placeholder in @optiq/config MARGIN, margin-v2, decided 29 Nov 2026):
// - a bought option blocks the premium paid;
// - a sold option blocks a share of the underlying's value, or, when a bought option of the
//   same type and expiry sits further out of the money, at most the spread's width (its
//   maximum loss per unit);
// - for each expiry, sold calls and sold puts cannot both lose at once, so only the larger side
//   is charged, plus the premium of the sold options on the other side (as exchange margin
//   offsets a short strangle). The rate is to be calibrated against broker-calculator figures.
import type { Position } from '../types';

export type MarginRates = { nakedShortBps: number };

type Side = { margin: number; premium: number };

/** Margin each sold option needs on its own: hedged units at the spread width, the rest naked. */
function soldSideMargins(open: readonly Position[], naked: number): Map<string, Side> {
  // Units of each bought option still free to protect a sold one.
  const free = new Map(open.filter((p) => p.side === 'buy').map((p) => [p.positionId, p.quantity]));
  const sells = open
    .filter((p) => p.side === 'sell')
    .sort((a, b) => a.positionId.localeCompare(b.positionId));
  const sides = new Map<string, Side>();
  for (const s of sells) {
    let left = s.quantity;
    let margin = 0;
    const hedges = open
      .filter(
        (b) =>
          b.side === 'buy' &&
          b.optionType === s.optionType &&
          b.expiry === s.expiry &&
          (s.optionType === 'CE' ? b.strikePaise > s.strikePaise : b.strikePaise < s.strikePaise),
      )
      .sort(
        (a, b) => Math.abs(a.strikePaise - s.strikePaise) - Math.abs(b.strikePaise - s.strikePaise),
      );
    for (const h of hedges) {
      if (left === 0) break;
      const units = Math.min(left, free.get(h.positionId) ?? 0);
      if (units === 0) continue;
      free.set(h.positionId, (free.get(h.positionId) ?? 0) - units);
      margin += units * Math.min(naked, Math.abs(h.strikePaise - s.strikePaise));
      left -= units;
    }
    margin += left * naked;
    const key = `${s.expiry}|${s.optionType}`;
    const side = sides.get(key) ?? { margin: 0, premium: 0 };
    side.margin += margin;
    side.premium += s.entryPricePaise * s.quantity;
    sides.set(key, side);
  }
  return sides;
}

export function instanceMargin(
  positions: readonly Position[],
  spotPaise: number,
  rates: MarginRates,
): number {
  const open = positions.filter((p) => p.open);
  let total = 0;
  for (const p of open) if (p.side === 'buy') total += p.entryPricePaise * p.quantity;

  const naked = Math.ceil((spotPaise * rates.nakedShortBps) / 10_000);
  const sides = soldSideMargins(open, naked);
  const expiries = new Set([...sides.keys()].map((k) => k.split('|')[0]));
  for (const expiry of expiries) {
    const none: Side = { margin: 0, premium: 0 };
    const calls = sides.get(`${expiry}|CE`) ?? none;
    const puts = sides.get(`${expiry}|PE`) ?? none;
    // The larger side is charged in full; the other side adds only its premium.
    total += calls.margin > puts.margin ? calls.margin + puts.premium : puts.margin + calls.premium;
  }
  return total;
}
