import { describe, expect, it } from 'vitest';
import { CHARGES, FILL_MODEL, MARGIN } from './paper';
import { PAPER_SETTING_FIELDS, paperModel } from './paper-settings';

describe('per-user paper assumptions', () => {
  it('with nothing set, every figure is the default', () => {
    const m = paperModel(null);
    expect(m.fill.slippageTicks).toBe(FILL_MODEL.slippageTicks);
    expect(m.charges.brokeragePerOrderPaise).toBe(CHARGES.brokeragePerOrderPaise);
    expect(m.charges.exchangePerTenMillion).toEqual(CHARGES.exchangePerTenMillion);
    expect(m.margin.nakedShortBps).toBe(MARGIN.nakedShortBps);
    expect(m.version.endsWith('+custom')).toBe(false);
  });

  it('uses the figures the user set and marks the model as custom', () => {
    const m = paperModel({ slippageTicks: 0, exchangeBsePerTenMillion: 100, nakedShortBps: 1500 });
    expect(m.fill.slippageTicks).toBe(0);
    expect(m.charges.exchangePerTenMillion).toEqual({
      NSE: CHARGES.exchangePerTenMillion.NSE,
      BSE: 100,
    });
    expect(m.margin.nakedShortBps).toBe(1500);
    expect(m.version).toMatch(/\+custom$/);
    expect(m.overrides).toEqual({
      slippageTicks: 0,
      exchangeBsePerTenMillion: 100,
      nakedShortBps: 1500,
    });
  });

  it('ignores unknown, fractional and out-of-range values', () => {
    const m = paperModel({ slippageTicks: 2.5, gstBps: -1, nakedShortBps: 99_999, other: 3 });
    expect(m.overrides).toEqual({});
  });

  it('every default sits inside its allowed range', () => {
    for (const f of PAPER_SETTING_FIELDS) {
      expect(f.default, f.key).toBeGreaterThanOrEqual(f.min);
      expect(f.default, f.key).toBeLessThanOrEqual(f.max);
    }
  });
});
