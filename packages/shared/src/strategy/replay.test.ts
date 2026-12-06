import { describe, expect, it } from 'vitest';
import type { AdjustmentRule } from './definition';
import { replayFigures, type DrawnWhatIf } from './replay';
import { replayWords, type NamedLeg } from './replay-words';

// The weekly short strangle's rule 1 on a sample market: NIFTY 26,010, lot 65. The call has
// doubled at about 26,145; the put is rolled from 25,600 to 25,750.
const start: NamedLeg[] = [
  {
    legId: 'CE',
    side: 'sell',
    optionType: 'CE',
    strikePaise: 2_640_000,
    quantity: 65,
    entryPricePaise: 2_722,
  },
  {
    legId: 'PE',
    side: 'sell',
    optionType: 'PE',
    strikePaise: 2_560_000,
    quantity: 65,
    entryPricePaise: 2_678,
  },
];
const w: DrawnWhatIf = {
  drawn: true,
  ruleId: 'rollPut',
  ruleName: 'Call premium doubled: roll the put closer',
  direction: 'up',
  triggerSpotPaise: 2_614_500,
  estimatedLevel: true,
  changes: [
    {
      effect: 'close',
      legId: 'PE',
      side: 'buy',
      optionType: 'PE',
      strikePaise: 2_560_000,
      lots: 1,
      quantity: 65,
      pricePaise: 1_311,
    },
    {
      effect: 'open',
      legId: 'PE',
      side: 'sell',
      optionType: 'PE',
      strikePaise: 2_575_000,
      lots: 1,
      quantity: 65,
      pricePaise: 2_934,
    },
  ],
  legs: [
    {
      side: 'sell',
      optionType: 'CE',
      strikePaise: 2_640_000,
      quantity: 65,
      entryPricePaise: 2_722,
      expiry: '2026-12-08',
    },
    {
      side: 'sell',
      optionType: 'PE',
      strikePaise: 2_575_000,
      quantity: 65,
      entryPricePaise: 2_934,
      expiry: '2026-12-08',
    },
  ],
  realisedPaise: (2_678 - 1_311) * 65,
  openPnlPaise: -88_200,
  netDeltaBefore: -11.7,
  netDeltaAfter: -7.4,
  watched: {
    legId: 'CE',
    optionType: 'CE',
    strikePaise: 2_640_000,
    entryPricePaise: 2_722,
    pricePaise: 5_447,
  },
};
const rule: AdjustmentRule = {
  id: 'rollPut',
  name: w.ruleName,
  enabled: true,
  priority: 1,
  cooldownMinutes: 30,
  maxRuns: 2,
  trigger: { kind: 'premium_multiple', legId: 'CE', multiplePct: 200 },
  action: { kind: 'roll_leg', legId: 'PE' },
};

describe('replayFigures', () => {
  it('compares the strangle before and after rolling the untested put up', () => {
    const f = replayFigures(start, w);
    expect(f.netCashPaise).toBe((2_934 - 1_311) * 65);
    expect(f.bookedPaise).toBe(88_855);
    expect(f.before.maxProfitPaise).toBe((2_722 + 2_678) * 65);
    expect(f.after.maxProfitPaise).toBe((2_722 + 2_934) * 65 + 88_855);
    expect(f.before.uncapped).toEqual({ above: true, below: true });
    expect(f.before.breakEvensPaise).toEqual([2_554_600, 2_645_400]);
    expect(f.after.breakEvensPaise[0]).toBeGreaterThan(f.before.breakEvensPaise[0] ?? Infinity);
    // Back at the old lower breakeven the rolled position is in loss.
    expect(f.reverse?.levelPaise).toBe(2_554_600);
    expect(Math.abs(f.reverse?.beforePaise ?? Infinity)).toBeLessThan(100);
    expect(f.reverse?.afterPaise ?? 0).toBeLessThan(-800_000);
  });
});

describe('replayWords', () => {
  it('names the strikes and uses trading terms', () => {
    const words = replayWords(rule, w, replayFigures(start, w), start, 'NIFTY');
    expect(words.what).toBe(
      'When the sold 26,400 CE trades at 2× its entry price, NIFTY is about 26,145. Optiq buys back the sold 25,600 PE and sells the 25,750 PE. This rolls the untested side up, closer to NIFTY, so it collects more premium.',
    );
    expect(words.pnl).toContain('Closing the 25,600 PE books +₹889 on it.');
    expect(words.pnl).toContain('net credit of ₹1,055');
    expect(words.pnl).toContain('Max profit at expiry goes from ₹3,510 to ₹4,565.');
    expect(words.pnl).toContain('so a further rise costs less per point');
    expect(words.tradeoff).toContain('If NIFTY turns back to 25,546, the old lower breakeven');
    expect(words.tradeoff).toContain('The loss is still uncapped on both sides.');
  });
});
