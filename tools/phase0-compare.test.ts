import { describe, expect, it } from 'vitest';
import { compareBars, runGaps, usage } from './phase0-compare';

describe('compareBars', () => {
  it('counts shared minutes, matching closes and one-sided minutes', () => {
    const live = [
      [60_000, 1, 1, 1, 100, 3],
      [120_000, 1, 1, 1, 105, 2],
      [180_000, 1, 1, 1, 90, 1],
    ];
    const candles = [
      [60_000, 1, 1, 1, 100, 10, 5],
      [120_000, 1, 1, 1, 110, 10, 5],
      [240_000, 1, 1, 1, 95, 10, 5],
    ];
    expect(compareBars(live, candles)).toEqual({
      liveMinutes: 3,
      candleMinutes: 3,
      both: 2,
      closeMatches: 1,
      maxCloseDiffPaise: 5,
      onlyLive: 1,
      onlyCandle: 1,
    });
  });
});

describe('usage and background gaps', () => {
  it('reports data and battery over a session', () => {
    const base = { txBytes: 0, charging: false, powerSave: false };
    expect(
      usage([
        { ...base, at: 0, rxBytes: 0, batteryPct: 90 },
        { ...base, at: 3_600_000, rxBytes: 10 * 1_048_576, batteryPct: 84 },
      ]),
    ).toEqual({ hours: 1, dataMb: 10, batteryDropPct: 6, charged: false });
  });

  it('measures the spacing of background runs', () => {
    expect(runGaps([{ at: 0 }, { at: 15 * 60_000 }, { at: 45 * 60_000 }])).toEqual({
      count: 3,
      medianMin: 30,
      maxMin: 30,
    });
  });
});
