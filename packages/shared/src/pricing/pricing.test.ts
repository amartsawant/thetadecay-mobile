import { describe, expect, it } from 'vitest';
import { bsGreeks, bsPrice, impliedVol, yearsToExpiry, type BsInput } from './black-scholes';
import { chanceOfProfit, legModel, netGreeks, oneSdRange, pnlToday } from './model';
import { normCdf } from './normal';
import type { PayoffLeg } from './payoff';

const hull: BsInput = { kind: 'CE', spot: 42, strike: 40, years: 0.5, vol: 0.2, rate: 0.1 };

describe('normal distribution', () => {
  it('matches table values', () => {
    expect(normCdf(0)).toBeCloseTo(0.5, 7);
    expect(normCdf(1.96)).toBeCloseTo(0.975, 4);
    expect(normCdf(-1)).toBeCloseTo(0.158655, 5);
  });
});

describe('Black-Scholes', () => {
  it('prices the textbook example (Hull: call 4.76, put 0.81)', () => {
    expect(bsPrice(hull)).toBeCloseTo(4.76, 2);
    expect(bsPrice({ ...hull, kind: 'PE' })).toBeCloseTo(0.81, 2);
  });

  it('keeps put-call parity', () => {
    const c = bsPrice(hull);
    const p = bsPrice({ ...hull, kind: 'PE' });
    expect(c - p).toBeCloseTo(hull.spot - hull.strike * Math.exp(-hull.rate * hull.years), 8);
  });

  it('Greeks match finite differences', () => {
    const at = { ...hull, spot: 26_000, strike: 26_200, years: 7 / 365, vol: 0.12, rate: 0.065 };
    const g = bsGreeks(at);
    const h = 1;
    const up = bsPrice({ ...at, spot: at.spot + h });
    const down = bsPrice({ ...at, spot: at.spot - h });
    expect(g.delta).toBeCloseTo((up - down) / (2 * h), 4);
    expect(g.gamma).toBeCloseTo((up - 2 * bsPrice(at) + down) / (h * h), 5);
    const vega =
      bsPrice({ ...at, vol: at.vol + 0.0001 }) - bsPrice({ ...at, vol: at.vol - 0.0001 });
    expect(g.vega).toBeCloseTo(vega / 0.0002 / 100, 3);
    const day = 1 / 365;
    const theta = bsPrice({ ...at, years: at.years - day }) - bsPrice(at);
    expect(g.theta).toBeCloseTo(theta, 0);
    expect(bsGreeks({ ...at, kind: 'PE' }).delta).toBeCloseTo(g.delta - 1, 8);
  });

  it('at expiry an option is worth its intrinsic value', () => {
    expect(bsPrice({ ...hull, years: 0 })).toBe(2);
    expect(bsPrice({ ...hull, kind: 'PE', years: 0 })).toBe(0);
    expect(bsGreeks({ ...hull, years: 0 }).delta).toBe(1);
  });

  it('implied volatility returns the volatility that made the price', () => {
    for (const vol of [0.08, 0.15, 0.4]) {
      for (const kind of ['CE', 'PE'] as const) {
        const i = { ...hull, kind, vol };
        expect(impliedVol(bsPrice(i), i)).toBeCloseTo(vol, 5);
      }
    }
  });

  it('implied volatility is null when no volatility fits', () => {
    expect(impliedVol(1.5, hull)).toBeNull(); // below intrinsic
    expect(impliedVol(50, hull)).toBeNull(); // above the spot
    expect(impliedVol(3, { ...hull, years: 0 })).toBeNull();
  });

  it('counts time to 15:30 IST on the expiry day', () => {
    const now = Date.parse('2026-12-01T10:00:00Z'); // 15:30 IST
    expect(yearsToExpiry('2026-12-01', now)).toBe(0);
    expect(yearsToExpiry('2026-12-02', now)).toBeCloseTo(1 / 365, 10);
  });
});

const now = Date.parse('2026-11-24T04:00:00Z'); // 09:30 IST, 7 days before expiry
const expiry = '2026-12-01';
const call: PayoffLeg & { expiry: string } = {
  side: 'sell',
  optionType: 'CE',
  strikePaise: 2_650_000,
  quantity: 65,
  entryPricePaise: 4_000,
  expiry,
};
const put: PayoffLeg & { expiry: string } = {
  side: 'sell',
  optionType: 'PE',
  strikePaise: 2_550_000,
  quantity: 65,
  entryPricePaise: 4_500,
  expiry,
};
const strangle = [call, put];

describe('leg model', () => {
  const input = {
    ...call,
    pricePaise: 4_000,
    providerIvPct: null,
    providerGreeks: null,
  };

  it("uses the provider's IV and Greeks when sent", () => {
    const greeks = { delta: 0.2, gamma: 0.001, theta: -5, vega: 10 };
    const m = legModel(
      { ...input, providerIvPct: 11, providerGreeks: greeks },
      2_600_000,
      now,
      0.065,
    );
    expect(m).toEqual({ ivPct: 11, greeks, source: 'provider' });
  });

  it('estimates IV from the price otherwise, and the estimate reprices the leg', () => {
    const m = legModel(input, 2_600_000, now, 0.065);
    expect(m.source).toBe('estimate');
    expect(m.ivPct).not.toBeNull();
    const today = pnlToday([call], [m.ivPct], 2_600_000, now, 0.065);
    expect(Math.abs(today ?? 99)).toBeLessThanOrEqual(1);
  });

  it('has no IV or Greeks without a price', () => {
    expect(legModel({ ...input, pricePaise: null }, 2_600_000, now, 0.065)).toEqual({
      ivPct: null,
      greeks: null,
      source: 'estimate',
    });
  });

  it('net Greeks sign sold legs negative', () => {
    const g = { delta: 0.2, gamma: 0.001, theta: -5, vega: 10 };
    const net = netGreeks(strangle, [
      { ivPct: 11, greeks: g, source: 'provider' },
      { ivPct: 12, greeks: { ...g, delta: -0.2 }, source: 'provider' },
    ]);
    expect(net?.delta).toBeCloseTo(0, 10);
    expect(net?.theta).toBeCloseTo(5 * 65 * 2, 10);
    expect(net?.vega).toBeCloseTo(-10 * 65 * 2, 10);
  });
});

describe('ranges and odds', () => {
  it('one standard deviation range is symmetric in log terms', () => {
    const r = oneSdRange(2_600_000, 12, 7 / 365);
    expect(r.lowPaise).toBeLessThan(2_600_000);
    expect(Math.log(2_600_000 / r.lowPaise)).toBeCloseTo(Math.log(r.highPaise / 2_600_000), 5);
  });

  it('a long call profits only above strike plus premium', () => {
    const longCall = [{ ...call, side: 'buy' as const }];
    const p = chanceOfProfit(longCall, 2_600_000, 12, now, 0.065) ?? 0;
    const years = yearsToExpiry(expiry, now);
    const sd = 0.12 * Math.sqrt(years);
    const be = 2_654_000;
    const expected = normCdf((Math.log(2_600_000 / be) + (0.065 - 0.0072) * years) / sd);
    expect(p).toBeCloseTo(expected, 8);
  });

  it('a short strangle and its mirror long strangle add up to one', () => {
    const long = strangle.map((l) => ({ ...l, side: 'buy' as const }));
    const a = chanceOfProfit(strangle, 2_600_000, 12, now, 0.065) ?? 0;
    const b = chanceOfProfit(long, 2_600_000, 12, now, 0.065) ?? 0;
    expect(a).toBeGreaterThan(0.5);
    expect(a + b).toBeCloseTo(1, 8);
  });

  it('gives no odds for legs on different expiries', () => {
    const mixed = [call, { ...put, expiry: '2026-12-08' }];
    expect(chanceOfProfit(mixed, 2_600_000, 12, now, 0.065)).toBeNull();
  });
});
