import { describe, expect, it } from 'vitest';
import { payoffAt, payoffCurve, payoffStats, type PayoffLeg } from './payoff';

const r = (rupees: number): number => Math.round(rupees * 100);
const leg = (
  side: 'buy' | 'sell',
  optionType: 'CE' | 'PE',
  strike: number,
  price: number,
  quantity = 65,
): PayoffLeg => ({
  side,
  optionType,
  strikePaise: r(strike),
  entryPricePaise: r(price),
  quantity,
});

describe('payoffStats', () => {
  it('short strangle: capped profit, open-ended loss, two break-evens', () => {
    const legs = [leg('sell', 'CE', 26450, 46.5), leg('sell', 'PE', 25650, 44)];
    const s = payoffStats(legs);
    expect(s?.maxProfitPaise).toBe(r(90.5 * 65));
    expect(s?.maxLossPaise).toBeNull();
    expect(s?.breakEvensPaise).toEqual([r(25559.5), r(26540.5)]);
  });

  it('iron fly: both sides capped', () => {
    const legs = [
      leg('sell', 'CE', 26000, 100),
      leg('sell', 'PE', 26000, 100),
      leg('buy', 'CE', 26300, 20),
      leg('buy', 'PE', 25700, 20),
    ];
    const s = payoffStats(legs);
    expect(s?.maxProfitPaise).toBe(r(160 * 65));
    expect(s?.maxLossPaise).toBe(r(-140 * 65));
    expect(s?.breakEvensPaise).toEqual([r(25840), r(26160)]);
  });

  it('long straddle: open-ended profit, loss is the premium', () => {
    const legs = [leg('buy', 'CE', 26000, 120), leg('buy', 'PE', 26000, 110)];
    const s = payoffStats(legs);
    expect(s?.maxProfitPaise).toBeNull();
    expect(s?.maxLossPaise).toBe(r(-230 * 65));
    expect(s?.breakEvensPaise).toEqual([r(25770), r(26230)]);
  });

  it('agrees with payoffAt at each break-even', () => {
    const legs = [leg('sell', 'CE', 26450, 46.5), leg('sell', 'PE', 25650, 44)];
    for (const b of payoffStats(legs)?.breakEvensPaise ?? []) {
      expect(Math.abs(payoffAt(legs, b))).toBeLessThan(100);
    }
  });

  it('has nothing to say without legs', () => {
    expect(payoffStats([])).toBeNull();
  });
});

describe('payoffCurve', () => {
  it('covers spot and both break-evens and keeps the strikes as corners', () => {
    const legs = [leg('sell', 'CE', 26450, 46.5), leg('sell', 'PE', 25650, 44)];
    const curve = payoffCurve(legs, r(26043));
    const xs = curve.map((p) => p.spotPaise);
    expect(xs[0]).toBeLessThan(r(25559.5));
    expect(xs.at(-1)).toBeGreaterThan(r(26540.5));
    expect(xs).toContain(r(26450));
    expect(xs).toContain(r(25650));
    expect([...xs].sort((a, b) => a - b)).toEqual(xs);
  });
});
