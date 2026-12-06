// Strikes picked by price (target premium, target delta) and the net-delta trigger.
import { TEST_STRATEGY } from '@optiq/config';
import { optionKey, type LegSpec, type TriggerSpec } from '@optiq/shared';
import { describe, expect, it } from 'vitest';
import { compileTriggers } from './compile';
import { optionDelta } from './greeks';
import { resolveLegs } from './strikes';
import { at, EXPIRIES, INDEX, market, readyState, STEP, STRIKES, step } from './testing';
import { checkTrigger } from './triggers';
import type { MarketView } from './types';

const SPOT = 2_400_000;
const EXPIRY = EXPIRIES[0] ?? '';

function leg(optionType: 'CE' | 'PE', strike: LegSpec['strike']): LegSpec {
  return {
    id: optionType,
    side: 'sell',
    optionType,
    lots: 1,
    expiry: { kind: 'nearest_weekly' },
    strike,
  };
}

/** Give every option of the nearest expiry a provider delta from a rule on steps out of the money. */
function withDeltas(m: MarketView, rule: (otm: number) => number): MarketView {
  const quotes = { ...m.quotes };
  for (const k of STRIKES) {
    for (const type of ['CE', 'PE'] as const) {
      const key = optionKey(INDEX, EXPIRY, k, type);
      const q = quotes[key];
      if (!q) continue;
      const otm = ((type === 'CE' ? k - SPOT : SPOT - k) / STEP) | 0;
      const d = rule(otm);
      quotes[key] = { ...q, delta: type === 'CE' ? d : -d };
    }
  }
  return { ...m, quotes };
}

const resolveOne = (spec: LegSpec, m: MarketView) => resolveLegs([spec], m, INDEX, SPOT);

describe('target premium strike', () => {
  it('picks the strike whose price is nearest the target', () => {
    // The test prices fall 1 paisa for every 5 paise out of the money from ₹150.
    const r = resolveOne(
      leg('CE', { method: 'target_premium', premiumPaise: 10_000 }),
      market(SPOT, at('09:30')),
    );
    expect(r.ok && r.legs[0]?.strikePaise).toBe(SPOT + 25_000);
    const p = resolveOne(
      leg('PE', { method: 'target_premium', premiumPaise: 10_000 }),
      market(SPOT, at('09:30')),
    );
    expect(p.ok && p.legs[0]?.strikePaise).toBe(SPOT - 25_000);
  });

  it('refuses with no_price when no strike has a fresh price', () => {
    const m = market(SPOT, at('09:30'));
    const stale = market(SPOT, at('09:30'), { staleKeys: Object.keys(m.quotes) });
    const r = resolveOne(leg('CE', { method: 'target_premium', premiumPaise: 10_000 }), stale);
    expect(r).toEqual({ ok: false, failure: { legId: 'CE', reason: 'no_price' } });
  });
});

describe('target delta strike', () => {
  it('uses the provider delta when the quote carries one', () => {
    const m = withDeltas(market(SPOT, at('09:30')), (otm) => Math.max(0, 0.5 - otm * 0.05));
    const c = resolveOne(leg('CE', { method: 'target_delta', deltaBps: 2_500 }), m);
    expect(c.ok && c.legs[0]?.strikePaise).toBe(SPOT + 5 * STEP);
    const p = resolveOne(leg('PE', { method: 'target_delta', deltaBps: 2_500 }), m);
    expect(p.ok && p.legs[0]?.strikePaise).toBe(SPOT - 5 * STEP);
  });

  it('breaks a tie toward the strike further out of the money', () => {
    // 0.375 and 0.25 are equally far from 0.3125.
    const m = withDeltas(market(SPOT, at('09:30')), (otm) => Math.max(0, 0.5 - otm * 0.125));
    const c = resolveOne(leg('CE', { method: 'target_delta', deltaBps: 3_125 }), m);
    expect(c.ok && c.legs[0]?.strikePaise).toBe(SPOT + 2 * STEP);
    const p = resolveOne(leg('PE', { method: 'target_delta', deltaBps: 3_125 }), m);
    expect(p.ok && p.legs[0]?.strikePaise).toBe(SPOT - 2 * STEP);
  });

  it('falls back to a Black-Scholes delta from the price, as backtests do', () => {
    const m = market(SPOT, at('09:30'));
    const r = resolveOne(leg('CE', { method: 'target_delta', deltaBps: 2_500 }), m);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const chosen = r.legs[0]?.strikePaise ?? 0;
    expect(chosen).toBeGreaterThan(SPOT);
    const gap = (k: number): number => {
      const d = optionDelta(
        m,
        {
          key: optionKey(INDEX, EXPIRY, k, 'CE'),
          optionType: 'CE',
          strikePaise: k,
          expiry: EXPIRY,
        },
        SPOT,
      );
      return d === undefined ? Infinity : Math.abs(d - 0.25);
    };
    expect(gap(chosen)).toBeLessThanOrEqual(gap(chosen - STEP));
    expect(gap(chosen)).toBeLessThanOrEqual(gap(chosen + STEP));
  });
});

describe('net delta trigger', () => {
  const def = TEST_STRATEGY.definition;
  const entered = step(def, readyState(def), market(SPOT, at('09:30'))).state;
  const trig = (direction: 'up' | 'down' | 'either'): TriggerSpec => ({
    kind: 'net_delta',
    direction,
    deltaBps: 3_000,
  });
  const ce = optionKey(INDEX, EXPIRY, SPOT, 'CE');
  const pe = optionKey(INDEX, EXPIRY, SPOT, 'PE');
  const priced = (ceDelta: number, peDelta: number, staleKeys: string[] = []): MarketView => {
    const m = market(SPOT, at('10:00'), { staleKeys });
    const q = { ...m.quotes };
    const c = q[ce];
    const p = q[pe];
    if (c) q[ce] = { ...c, delta: ceDelta };
    if (p) q[pe] = { ...p, delta: peDelta };
    return { ...m, quotes: q };
  };

  it('stays quiet while the short straddle is balanced', () => {
    expect(checkTrigger(trig('either'), entered, priced(0.5, -0.5)).met).toBe(false);
  });

  it('fires in the direction the net delta passed the limit', () => {
    // Short call 0.8 and short put -0.3: net -0.5 per lot set.
    const m = priced(0.8, -0.3);
    expect(checkTrigger(trig('either'), entered, m)).toEqual({
      met: true,
      reason: 'Net delta -0.50 per lot set',
    });
    expect(checkTrigger(trig('down'), entered, m).met).toBe(true);
    expect(checkTrigger(trig('up'), entered, m).met).toBe(false);
  });

  it('divides by the lot multiplier', () => {
    const doubled = { ...entered, config: { ...entered.config, lotMultiplier: 2 } };
    expect(checkTrigger(trig('either'), doubled, priced(0.8, -0.3)).met).toBe(false);
  });

  it('never fires on a stale leg price', () => {
    expect(checkTrigger(trig('either'), entered, priced(0.8, -0.3, [ce])).met).toBe(false);
  });

  it('watches spot as well as the held legs', () => {
    const withRule = {
      ...def,
      adjustments: [{ ...def.adjustments[0], id: 'delta', enabled: true, trigger: trig('either') }],
    } as typeof def;
    expect(compileTriggers(withRule, entered, market(SPOT, at('10:00'))).watch).toContain(
      market(SPOT, at('10:00')).spotKey,
    );
  });
});
